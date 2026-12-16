"""Fetch and verify Node.js 24.20.0 for the Windows/macOS installers. No npm or elevated access needed."""
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
import argparse, hashlib, json, os, shutil, tarfile, tempfile, urllib.request, zipfile

VERSION = "24.20.0"
ROOT = "https://nodejs.org/dist/v" + VERSION + "/"
# Independently verified against https://nodejs.org/en/blog/release/v24.20.0
PINS = {
    "win-x64": ("zip", "6cac9ffbca8f6a47091e4b5c772e0606049c3871cb67d900c0cedde630e545ba", "5c976096e04e5c2c1f091938926234cc9fbebfe9787ddd149351b3b0ecc707b5"),
    "darwin-arm64": ("tar.gz", "40e5607e5ecb3db9192723776da2d75d966260fc74a7a9e731c1bd67dda96bc8", "9d050fd455b56426e25d4d603c7c501cbb2630348e836cf221dcce748e90588a"),
    "darwin-x64": ("tar.gz", "9e5b2644cf107befb6aefca676b96d3296bc10138096f022ed378d6233ed81f4", "bb37f3a05d1104a9ca2488718a32ff07f3d0725b7b7b6a04bb26a5af7213fe12")
}

def sha(path):
    h = hashlib.sha256()
    with path.open("rb") as src:
        for block in iter(lambda: src.read(1024 * 1024), b""):
            h.update(block)
    return h.hexdigest()

def prepare(base, target, offline):
    ext, digest, binary_digest = PINS[target]
    folder = "node-v" + VERSION + "-" + target
    archive = base / (folder + "." + ext)
    win = target == "win-x64"
    output = base / ("windows" if win else folder)
    exe = "node.exe" if win else "node"
    with tempfile.TemporaryDirectory(dir=base) as temp:
        stage = Path(temp)
        if not archive.exists():
            if offline:
                raise FileNotFoundError(archive)
            tmp = stage / "archive"
            with urllib.request.urlopen(ROOT + archive.name, timeout=150) as r, tmp.open("wb") as out:
                if not r.geturl().startswith("https://nodejs.org/"):
                    raise RuntimeError("Untrusted download origin")
                shutil.copyfileobj(r, out)
            if sha(tmp) != digest:
                raise ValueError("Downloaded SHA-256 mismatch: " + archive.name)
            tmp.replace(archive)
        if sha(archive) != digest:
            raise ValueError("Cache SHA-256 mismatch: " + archive.name)
        with (zipfile.ZipFile(archive) if win else tarfile.open(archive, "r:gz")) as arc:
            read = arc.open if win else arc.extractfile
            for src, dst in [("node.exe" if win else "bin/node", exe), ("LICENSE", "LICENSE")]:
                with read(folder + "/" + src) as inp, (stage / dst).open("wb") as out:
                    shutil.copyfileobj(inp, out)
        if sha(stage / exe) != binary_digest:
            raise ValueError("Extracted SHA-256 mismatch: " + target)
        if not win:
            os.chmod(stage / exe, 0o755)
        output.mkdir(exist_ok=True)
        for name in [exe, "LICENSE"]:
            dst = output / name
            if dst.exists():
                if sha(dst) != sha(stage / name):
                    raise ValueError("Existing runtime differs: " + str(dst))
            else:
                (stage / name).replace(dst)
    return target, {"node": binary_digest, "bytes": (output / exe).stat().st_size, "license": sha(output / "LICENSE")}

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("destination", type=Path, help="Build cache directory outside the source tree")
    p.add_argument("--offline", action="store_true", help="Only verify and extract existing official archives")
    args = p.parse_args()
    args.destination.mkdir(parents=True, exist_ok=True)
    with ThreadPoolExecutor(max_workers=3) as pool:
        results = dict(pool.map(lambda t: prepare(args.destination, t, args.offline), PINS))
    print(json.dumps(results, indent=2))

if __name__ == "__main__":
    main()
