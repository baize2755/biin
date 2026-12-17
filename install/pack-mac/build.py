"""Build a self-contained Universal 2 desktop .pkg using a staged Biin payload."""
from pathlib import Path
import argparse
import hashlib
import json
import os
import plistlib
import struct
import subprocess
import sys
import tempfile
import time
import unicodedata
from collections import deque
import flatpkg
import native

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
APPS = {'cloud': ('独立工作台云端','云端工作台'), 'hub': ('柏应管理端','柏应'), 'local': ('独立工作台本地版','本地工作台')}
NODE = {
    'x86_64': ('x64','bb37f3a05d1104a9ca2488718a32ff07f3d0725b7b7b6a04bb26a5af7213fe12'),
    'arm64': ('arm64','9d050fd455b56426e25d4d603c7c501cbb2630348e836cf221dcce748e90588a'),
}
LICENSE_HASH = '5888dbb9a1d2b18f2c3e6c5f6af1b39de658372b402a0577b002777f14c62ace'


def runtime(cache):
    parts = {}
    for arch,(suffix,digest) in NODE.items():
        root = cache / ('node-v24.20.0-darwin-'+suffix)
        part, license_text = (root/'node').read_bytes(), (root/'LICENSE').read_bytes()
        if hashlib.sha256(part).hexdigest()!=digest or hashlib.sha256(license_text).hexdigest()!=LICENSE_HASH:
            raise ValueError(f'Runtime or license does not match Node.js 24.20.0 {arch}')
        parts[arch] = part
    return native.universal(parts), license_text


def icon(kind):
    png = (REPO/'build'/('hub-icon.png' if kind=='hub' else 'baice-icon.png')).read_bytes()
    assert png.startswith(b'\x89PNG\r\n\x1a\n') and struct.unpack_from('>II',png,16)==(512,512)
    return struct.pack('>4sI4sI',b'icns',16+len(png),b'ic09',8+len(png))+png


def stage(source, title, identifier, version, kind, cache, executable):
    files = {'.':(0o40775,b'')}
    base = title+'.app/Contents/'
    def put(rel,body,mode=0o100644):
        dest = base+rel
        for folder in Path(dest).parents:
            files.setdefault(folder.as_posix(), (0o40755,b''))
        if dest in files:
            raise ValueError('Duplicate path '+dest)
        files[dest] = (mode,body)
    info = {
        'CFBundleName':title,'CFBundleDisplayName':title,'CFBundleIdentifier':identifier,
        'CFBundleInfoDictionaryVersion':'6.0','CFBundleDevelopmentRegion':'zh_CN',
        'CFBundlePackageType':'APPL','CFBundleIconFile':'App.icns','CFBundleExecutable':'Menu',
        'CFBundleVersion':version,'CFBundleShortVersionString':version,'LSUIElement':True,
        'LSMinimumSystemVersion':'13.5','NSHighResolutionCapable':True,
        'BIINMenu':APPS[kind][1],'BIINKind':kind,'BIINRemote':kind!='local',
    }
    put('Info.plist',plistlib.dumps(info))
    put('Resources/App.icns',icon(kind))
    put('MacOS/Menu',executable,0o100755)
    node,lic = runtime(cache)
    put('MacOS/node',node,0o100755)
    put('Resources/Node-LICENSE.txt',lic)
    if not (source/'install'/'launch.cjs').is_file():
        raise ValueError('No install/launch.cjs in prepared payload')
    if (source/'install'/'product.txt').read_text('utf-8-sig').strip()!=kind:
        raise ValueError('The selected app does not match install/product.txt')
    for path in source.rglob('*'):
        rel = path.relative_to(source).as_posix()
        if rel.lower() in ('node.exe','node-license.txt','node-license','license-node.txt'):
            continue
        if path.is_symlink() or (hasattr(path,'is_junction') and path.is_junction()):
            raise ValueError('Link in payload: '+rel)
        if path.is_dir():
            continue
        if (not path.is_file() or path.suffix.lower() in ('.exe','.key','.pem','.p12','.pfx','.db','.sqlite','.sqlite3','.bak','.dmg','.pkg','.msi') or
            path.name=='.env' or (path.name.startswith('.env.') and path.name!='.env.example') or '.git' in Path(rel).parts or '__pycache__' in Path(rel).parts):
            raise ValueError('Unexpected file in staged payload: '+rel)
        put('Resources/payload/'+rel,path.read_bytes())
    names = {unicodedata.normalize('NFD',path).casefold() for path in files}
    if len(names)!=len(files):
        raise ValueError('Duplicate macOS filesystem path')
    children = {}
    for path in files:
        if path!='.':
            children.setdefault(Path(path).parent.as_posix(),[]).append(path)
    queue, items = deque(['.']), []
    while queue:
        path = queue.popleft()
        items.append((path,*files[path]))
        queue.extend(sorted(children.get(path,[])))
    assert len(items)==len(files)
    return items


def apple_release(items, title, directory, output):
    # Developer certificates and the notary keychain profile belong to the publisher.
    if sys.platform!='darwin':
        raise RuntimeError('Apple release signing requires a macOS host')
    signing_app = os.environ['BIIN_APP_IDENTITY']
    signing_installer = os.environ['BIIN_INSTALLER_IDENTITY']
    profile = os.environ['BIIN_NOTARY_PROFILE']
    root = directory / 'stage'
    for rel,mode,body in items:
        dest=root/rel
        if mode & 0o40000:
            dest.mkdir(exist_ok=True)
        else:
            dest.write_bytes(body)
        dest.chmod(mode & 0o777)
    app = root / (title+'.app')
    def run(*arguments): subprocess.run(arguments,check=True)
    entitlement = directory / 'node.plist'
    entitlement.write_bytes(plistlib.dumps({'com.apple.security.cs.allow-jit':True}))
    for path in [app/'Contents'/'MacOS'/'node', app]:
        options = ['--entitlements',entitlement] if path!=app else []
        run('codesign','--force','--timestamp','--options','runtime','--sign',signing_app,*options,path)
    run('codesign','--verify','--deep','--strict','--verbose=2',app)
    run('productbuild','--component',app,'/Applications','--sign',signing_installer,'--timestamp',output)
    run('pkgutil','--check-signature',output)
    run('xcrun','notarytool','submit',output,'--keychain-profile',profile,'--wait')
    run('xcrun','stapler','staple',output)
    run('xcrun','stapler','validate',output)
    run('spctl','--assess','--type','install','--verbose',output)


def main():
    if not __debug__:
        raise RuntimeError('Run Python without -O to keep all format checks enabled')
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--kind',choices=APPS,required=True)
    p.add_argument('--source',type=Path,required=True)
    p.add_argument('--runtime-dir',type=Path,required=True)
    p.add_argument('--output',type=Path,required=True)
    p.add_argument('--llvm',type=Path)
    p.add_argument('--apple-release',action='store_true')
    p.add_argument('--version',default='3.5.2')
    args=p.parse_args()
    title=APPS[args.kind][0]
    identifier='work.biin.desktop.'+args.kind
    output=args.output.resolve()
    if output.suffix!='.pkg' or output.is_relative_to(args.source.resolve()):
        raise ValueError('Use a new .pkg outside the payload directory')
    output.parent.mkdir(exist_ok=True,parents=True)
    if output.exists():
        raise FileExistsError(output)
    with tempfile.TemporaryDirectory(dir=output.parent) as tmp:
        directory=Path(tmp)
        program=native.launcher(directory,args.llvm)
        items=stage(args.source,title,identifier,args.version,args.kind,args.runtime_dir,program)
        target=directory/output.name
        if args.apple_release:
            apple_release(items,title,directory,target)
        else:
            now=int(os.environ.get('SOURCE_DATE_EPOCH',time.time()))
            flatpkg.xar(target,{
                'PackageInfo':flatpkg.package_info(identifier,title,args.version,items),
                'Bom':flatpkg.build_bom(items,now),
                'Payload':flatpkg.cpio(items,now),
            })
            from verify import verify
            verify(target,items)
        target.replace(output)
    print(output.name, 'bytes',output.stat().st_size,'sha256',hashlib.sha256(output.read_bytes()).hexdigest())


if __name__ == '__main__':
    main()
