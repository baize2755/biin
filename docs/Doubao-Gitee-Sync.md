# 豆包 Work，请把指定的 BIIN 源码从 GitHub 同步到 Gitee

适用场景是我提供了完整提交号和 Git tree 的一次源码交付。请优先使用我已经授权的 GitHub 读取权限及 Gitee 目标仓库写权限，在具备 Git 命令行的临时工作区执行。通常只需这份 Markdown。如果需要连接账号，请让我通过官方授权界面完成。命令、链接、对话、回执里均不写入访问凭据。

## 第 1 步：确认交付范围

1. 确认源仓库、源分支、完整提交 SHA、tree SHA、Gitee 目标仓库和目标分支，缺项时只问缺失的内容。
2. 只同步指定的 Gitee 候选分支。可以新建它，也可以把已有分支快进到指定提交。同步前后保留默认分支、其他分支、标签、已发行安装包与附件。源分支后来有更新时仍使用本次指定提交。
3. 只用 Git 命令同步。仅能查看 GitHub 网页或逐个上传文件时，请说明能力限制。逐文件上传会产生另一个提交，无法核对原提交号。同步期间无需运行仓库里的代码、安装脚本或部署命令。

## 第 2 步：用 Git 取得并同步指定提交

成品交付说明会填好脚本开头全部六个值。将以下代码作为一个 Bash 脚本在临时工作区执行。Git 先从 GitHub 取回对象并比较提交和 tree，接着查看 Gitee 默认分支与指定目标。目标存在时先核对可否快进。最后从 Gitee 独立取回分支并核对同一提交、tree 及关键文件。

```bash
set -euo pipefail

github='填写 GitHub 仓库 HTTPS URL'
gitee='填写 Gitee 仓库 HTTPS URL'
source_branch='填写 GitHub 源分支'
target_branch='填写 Gitee 目标分支'
commit='填写 40 位 Git 提交 SHA'
tree='填写 40 位 Git tree SHA'

fail() {
  printf '%s\n' "$*" >&2
  exit 1
}

[[ "$commit" =~ ^[0-9a-f]{40}$ && "$tree" =~ ^[0-9a-f]{40}$ ]] ||
  fail '需要交付清单中的完整提交号及 tree SHA。'

source_ref="refs/heads/$source_branch"
target_ref="refs/heads/$target_branch"
git check-ref-format "$source_ref"
git check-ref-format "$target_ref"

scratch=$(mktemp -d)
git init -q "$scratch/source"
git -C "$scratch/source" fetch --no-tags --no-recurse-submodules "$github" \
  "$source_ref:refs/biin-sync/source"
git -C "$scratch/source" merge-base --is-ancestor "$commit" refs/biin-sync/source ||
  fail 'GitHub 源分支未包含交付清单的提交。'
[[ "$(git -C "$scratch/source" rev-parse "$commit^{commit}")" == "$commit" ]] ||
  fail 'GitHub 提交 SHA 不匹配。'
[[ "$(git -C "$scratch/source" rev-parse "$commit^{tree}")" == "$tree" ]] ||
  fail 'GitHub tree SHA 不匹配。'

default_ref=$(git ls-remote --symref "$gitee" HEAD |
  awk '$1 == "ref:" && $3 == "HEAD" { print $2 }')
[[ "$default_ref" == refs/heads/* ]] && git check-ref-format "$default_ref" ||
  fail '无法确认 Gitee 默认分支。'
[[ "$default_ref" != "$target_ref" ]] ||
  fail '指定目标是 Gitee 默认分支，同步停止。'

if target_info=$(git ls-remote --exit-code --heads "$gitee" "$target_ref"); then
  git -C "$scratch/source" fetch --no-tags --no-recurse-submodules "$gitee" \
    "$target_ref:refs/biin-sync/target"
  old=$(git -C "$scratch/source" rev-parse refs/biin-sync/target)
  [[ "$target_info" == "$old"$'\t'"$target_ref" ]] ||
    fail 'Gitee 目标分支在预检中发生变化，请重新核对。'
  git -C "$scratch/source" merge-base --is-ancestor "$old" "$commit" ||
    fail "Gitee 目标 $old 无法快进到 GitHub 提交 $commit，同步停止。"
else
  status=$?
  [[ "$status" == 2 ]] || fail "Gitee 分支读取失败，退出码 $status。"
  old='分支不存在'
fi
printf 'Target before: %s\n' "$old"

if [[ "$old" != "$commit" ]]; then
  git -C "$scratch/source" push --no-follow-tags --recurse-submodules=no "$gitee" \
    "$commit:$target_ref"
fi

git init -q "$scratch/readback"
git -C "$scratch/readback" fetch --no-tags --no-recurse-submodules "$gitee" \
  "$target_ref:refs/biin-sync/readback"
readback=refs/biin-sync/readback
actual_commit=$(git -C "$scratch/readback" rev-parse "$readback^{commit}")
actual_tree=$(git -C "$scratch/readback" rev-parse "$readback^{tree}")
printf 'Gitee commit: %s\nGitee tree: %s\n' "$actual_commit" "$actual_tree"
[[ "$actual_commit" == "$commit" && "$actual_tree" == "$tree" ]] ||
  fail 'Gitee 回读不一致，请报告实际值。'

for path in docs/Doubao-Work.md deploy/cloud/setup.sh install/prepare.py mobile/harmony/AppScope/app.json5; do
  git -C "$scratch/readback" cat-file -e "$readback:$path" ||
    fail "Gitee 交付缺少 $path"
  printf 'Verified: %s\n' "$path"
done
```

遇到权限不足、目标分支保护、分支分歧或回读不一致就停下，给我现状和报错摘要。遇到 GitHub 读取问题，如果我另提供了包含原始 `biin.bundle` 的备份 ZIP，先核验 ZIP 及 bundle 的 SHA-256。独立解包后，用 `git bundle verify` 及 `git bundle list-heads` 校验 bundle，确认其中分支与提交后，在原脚本的第一个 `git fetch` 中用 bundle 的绝对路径取代 `"$github"`，继续后续提交、tree 及 Gitee 校验。

## 第 3 步：发送回执并确认伙伴说明

1. 回执记录 GitHub 和 Gitee 的仓库、分支、Gitee 同步前后提交、tree、关键文件检查结果，以及目标分支链接。请区分已同步、已一致或遇到阻碍的情况。
2. 从刚回读的 Gitee 提交打开 `docs/Doubao-Work.md`，确认它是 OPC 伙伴逐步安装说明。把该文件链接或内容给我，我另行交给伙伴。此步骤只复核文档，不替伙伴部署，也不改他们已经使用的工作台。
3. 这次回执只证明候选源码的同步结果。安装包签名、发行、OTA 和生产部署有各自的授权和验收流程。
