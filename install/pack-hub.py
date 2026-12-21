"""Build the unsigned operator client only. No server URL, account or signing key is needed."""
import argparse
from hashlib import sha256
from pathlib import Path
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
VERSION = "3.6.0"


def run(*args):
    subprocess.run(args, check=True, cwd=HERE.parent)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("output", type=Path, help="New output directory outside the repository")
    parser.add_argument("--runtime", type=Path, help="Cache of checksum-pinned official Node archives")
    parser.add_argument("--offline", action="store_true")
    parser.add_argument("--llvm", type=Path, help="Linux cross-build directory with clang and ld64.lld")
    args = parser.parse_args()
    win = sys.platform == "win32"
    if not win and sys.platform != "darwin" and not args.llvm:
        parser.error("Use Windows x64 for MSI, macOS or Linux with --llvm for PKG")
    output = args.output.resolve()
    if output.is_relative_to(HERE.parent) or output.exists():
        parser.error("Choose a new output directory outside the source tree")
    python = (sys.executable, "-B")
    with tempfile.TemporaryDirectory(prefix="biin-hub-") as tmp:
        cache = args.runtime.resolve() if args.runtime else Path(tmp) / "runtime"
        if cache.is_relative_to(HERE.parent):
            parser.error("Keep runtime archives outside the source tree")
        run(*python, HERE / "fetch-runtimes.py", cache, *(["--offline"] if args.offline else []))
        staging = Path(tmp) / "payload"
        run(*python, HERE / "prepare.py", staging, "--kind", "hub", "--version", VERSION,
            *(["--windows", cache / "windows"] if win else []))
        platform = "Windows-x64.msi" if win else "macOS.pkg"
        output.mkdir(parents=True)
        package = output / ("BIIN-Hub-" + VERSION + "-" + platform)
        if win:
            run("powershell.exe", "-NoProfile", "-NonInteractive", "-File", HERE / "pack-win" / "build.ps1",
                "-Kind", "hub", "-Version", VERSION, "-Payload", staging / "hub", "-Output", package)
        else:
            run(*python, HERE / "pack-mac" / "build.py", "--kind", "hub", "--version", VERSION,
                "--source", staging / "hub", "--runtime-dir", cache, "--output", package,
                *(["--llvm", args.llvm.resolve()] if args.llvm else []))
            run(*python, HERE / "pack-mac" / "verify.py", package)
        checksum = sha256(package.read_bytes()).hexdigest() + "  " + package.name
        (output / "SHA256SUMS.txt").write_text(checksum + "\n", encoding="ascii")
        print(checksum)


if __name__ == "__main__":
    main()
