"""Check the committed Android APK before mirroring it. Never signs or publishes."""
import hashlib
import json
import re
import subprocess
from pathlib import Path
from zipfile import ZipFile

DIST = Path(__file__).resolve().parent
ROOT = DIST.parent.parent
APP = "com.biin.workspace.android"
CERT = "1af5aadea46fe343a4e073a683816a383238640f7961545fc24ffb40fc2b3c11"


def require(ok, reason):
    if not ok:
        raise SystemExit(reason)


def run(*args):
    return subprocess.check_output(args, cwd=ROOT, text=True).strip()


def main():
    manifest = json.loads((DIST / "manifest.json").read_text(encoding="utf-8"))
    require(manifest["schemaVersion"] == 1, "未知清单格式")
    for folder in ("mobile/android", "mobile/shared"):
        require(run("git", "rev-parse", "HEAD:" + folder) == manifest["sourceTrees"][folder],
                f"{folder} 的源码已变化，请核实并重新打包")
    items = [a for a in manifest["artifacts"] if a["platform"] == "android"]
    require(len(items) == 1, "应只有一个安卓包")
    a = items[0]
    name, code = a["versionName"], a["versionCode"]
    require(re.fullmatch(r"\d+\.\d+\.\d+", name) and type(code) is int and code > 0,
            "版本号无效")
    require(a["variant"] == "release" and a["signed"] is True and a["applicationId"] == APP,
            "仅接收已签名的柏应安卓 Release 包")
    apk = DIST / "android" / f"BIIN-Android-{name}-{code}.apk"
    require(apk.resolve() == apk and apk.relative_to(ROOT).as_posix() == a["path"], "路径不符")
    require(apk.stat().st_size == a["size"] and
            hashlib.sha256(apk.read_bytes()).hexdigest() == a["sha256"], "APK 大小或摘要不符")
    result = run("apksigner", "verify", "--verbose", "--print-certs", "-Werr", str(apk))
    require(a["signingCertificateSha256"] == CERT and
            f"Signer #1 certificate SHA-256 digest: {CERT}" in result.splitlines() and
            "Number of signers: 1" in result.splitlines(), "签名证书不符")
    require(a["signingSchemes"] == ["v2", "v3"] and all(
        f"Verified using v{i} scheme (APK Signature Scheme v{i}): true" in result.splitlines()
        for i in (2, 3)), "签名方案不符")
    info = run("aapt", "dump", "badging", str(apk))
    expected = f"package: name='{APP}' versionCode='{code}' versionName='{name}'"
    require(info.startswith(expected) and "application-debuggable" not in info and
            f"sdkVersion:'{a['minSdk']}'" in info.splitlines() and
            f"targetSdkVersion:'{a['targetSdk']}'" in info.splitlines(), "包内应用身份或版本不符")
    with ZipFile(apk) as z:
        require(z.read("assets/workspace.js") == (ROOT / "mobile/shared/workspace.js").read_bytes(),
                "包内工作台桥与源文件不一致")
    print(a["path"])


if __name__ == "__main__":
    main()
