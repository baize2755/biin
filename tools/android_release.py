"""Plan and stage an Android update. Never accesses signing credentials."""
import argparse
import hashlib
import json
import re
import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / "dist/mobile"
MANIFEST = DIST / "manifest.json"
GRADLE = ROOT / "mobile/android/app/build.gradle"
README = ROOT / "mobile/android/README.md"
SOURCES = ("mobile/android", "mobile/shared")
APP = "com.biin.workspace.android"


def require(ok, message):
    if not ok:
        raise SystemExit(message)


def run(*args):
    return subprocess.check_output(args, cwd=ROOT, text=True).strip()


def git(*args):
    return run("git", *args)


def trees():
    return {d: git("rev-parse", "HEAD:" + d) for d in SOURCES}


def version(name):
    require(re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", name), "安卓版本须为三段数字")
    return tuple(map(int, name.split(".")))


def next_version(previous, name, code):
    old_name, old_code = previous["versionName"], previous["versionCode"]
    current, old = version(name), version(old_name)
    if (current, code) == (old, old_code):
        name = f"{old[0]}.{old[1]}.{old[2] + 1}"
        code += 1
    require(version(name) > old and old_code < code <= 2100000000, "安卓版本号与构建号须同时递增")
    return name, code


def artifact_path(name, code):
    version(name)
    require(type(code) is int and code > 0, "构建号无效")
    return DIST / "android" / f"BIIN-Android-{name}-{code}.apk"


def field(text, key, pattern):
    values = re.findall(r"(?m)^[ \t]*" + key + r"[ \t]+(" + pattern + r")[ \t]*$", text)
    require(len(values) == 1, f"无法唯一确定 {key}")
    return values[0]


def last_release():
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    require(manifest["schemaVersion"] == 1, "清单格式变化")
    items = [a for a in manifest["artifacts"] if a["platform"] == "android"]
    require(len(items) == 1, "安卓发行记录须唯一")
    item = items[0]
    apk = artifact_path(item["versionName"], item["versionCode"])
    require(item["path"] == apk.relative_to(ROOT).as_posix() and apk.resolve() == apk
            and item["applicationId"] == APP and item["signed"] is True
            and item["variant"] == "release" and item["size"] == apk.stat().st_size
            and hashlib.sha256(apk.read_bytes()).hexdigest() == item["sha256"], "旧包或清单异常")
    return manifest, item, apk


def plan():
    manifest, previous, _ = last_release()
    if manifest["sourceTrees"] == trees():
        return None
    text = GRADLE.read_text(encoding="utf-8")
    require(field(text, "applicationId", "'[^']+'") == f"'{APP}'", "禁止更换应用身份")
    name = field(text, "versionName", "'[0-9.]+'")[1:-1]
    code = int(field(text, "versionCode", "[0-9]+"))
    return next_version(previous, name, code)


def prepare(name, code):
    text = GRADLE.read_text(encoding="utf-8")
    text = re.sub(r"(?m)^([ \t]*versionName[ \t]+)'[0-9.]+'[ \t]*$", rf"\g<1>'{name}'", text)
    text = re.sub(r"(?m)^([ \t]*versionCode[ \t]+)[0-9]+[ \t]*$", rf"\g<1>{code}", text)
    GRADLE.write_text(text, encoding="utf-8")
    intro = README.read_text(encoding="utf-8")
    intro = re.sub(r"\A# 柏应(?:工作台)? · Android [0-9.]+（[0-9]+）",
                   f"# 柏应 · Android {name}（{code}）", intro)
    README.write_text(intro, encoding="utf-8")


def stage(signed, name, code):
    manifest, entry, old = last_release()
    require(not git("status", "--porcelain", "--untracked-files=no"), "需要干净检出")
    dest = artifact_path(name, code)
    require(not dest.exists() and not dest.is_symlink(), "同名包已存在")
    require(signed.is_file() and not signed.is_symlink(), "签名产物缺失")
    info = run("aapt", "dump", "badging", str(signed))
    require(info.startswith(f"package: name='{APP}' versionCode='{code}' versionName='{name}'")
            and "application-debuggable" not in info, "安装包与发布计划不符")
    prepare(name, code)
    git("add", "--", str(GRADLE), str(README))
    if git("diff", "--cached", "--name-only"):
        git("commit", "-m", f"build(android): {name} ({code})")
    shutil.copyfile(signed, dest)
    digest = hashlib.sha256(dest.read_bytes()).hexdigest()
    relative = dest.relative_to(ROOT).as_posix()
    entry.update(versionName=name, versionCode=code, path=relative, sha256=digest,
                 size=dest.stat().st_size, minSdk=int(re.search(r"(?m)^sdkVersion:'(\d+)'", info)[1]),
                 targetSdk=int(re.search(r"(?m)^targetSdkVersion:'(\d+)'", info)[1]))
    manifest.update(sourceTrees=trees(), sourceCommit=git("rev-parse", "HEAD"))
    MANIFEST.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    require(run("python3", "dist/mobile/verify.py") == relative, "产物验签失败")
    sums = DIST / "SHA256SUMS.txt"
    lines = [f"{a['sha256']}  {a['path']}\n" for a in manifest["artifacts"]]
    sums.write_text("".join(lines), encoding="utf-8")
    run("sha256sum", "-c", str(sums))
    git("rm", "--", str(old))
    git("add", "--", str(dest), str(MANIFEST), str(sums))
    git("commit", "-m", f"release(android): {name} ({code})")
    print(relative)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("plan", "prepare", "stage"))
    parser.add_argument("--signed", type=Path)
    parser.add_argument("--output", type=Path, help="GitHub Actions output file for expected package metadata")
    args = parser.parse_args()
    target = plan()
    if args.action == "plan":
        if args.output and target:
            name, code = target
            with args.output.open("a", encoding="utf-8") as output:
                print(f"name={name}\ncode={code}", file=output)
        print("update" if target else "current")
    elif args.action == "prepare":
        if target:
            prepare(*target)
    else:
        require(target and args.signed, "无新版或未提供签名包")
        stage(args.signed.resolve(), *target)


if __name__ == "__main__":
    main()
