#!/usr/bin/env python3
"""Stage the two verified LPAPI Objective-C SDK variants for private iOS builds."""

import argparse
import hashlib
from pathlib import Path
from zipfile import ZipFile

OUTPUT = Path(__file__).resolve().parent / 'vendor' / 'LPAPI'
HEADER = (24778, '7df8b9c89f9c02b3f40e23fcd6e6c97a9f35596009da8cb363c6da0604916fa1')
LIBRARIES = {
    'Device': ('真机SDK', 2701944, '95853ad782246e922eff8ce52d4bd72e7e33ea2ddd3998cff4ea018fd4e288ec'),
    'Simulator': ('模拟器SDK', 5268536, 'd5e4be9f2ed6e4ca03696fd45c0b27ae81b434e3ff5b03808e82eabb08929b87'),
}


def read_verified(archive, member, size, digest):
    # The original vendor archive contains UTF-8 names with the ZIP UTF-8 flag unset.
    names = {member, member.encode('utf8').decode('cp437')}
    matches = [item for item in archive.infolist() if item.filename in names]
    if len(matches) != 1 or matches[0].file_size != size:
        raise ValueError(f'无法唯一识别 {member}，请选择原版 2026-03-04 iOS SDK')
    content = archive.read(matches[0])
    if hashlib.sha256(content).hexdigest() != digest:
        raise ValueError(f'{member} 校验失败，请核对厂商版本')
    return content


def stage(source):
    files = {}
    with ZipFile(source) as archive:
        for target, (folder, size, digest) in LIBRARIES.items():
            library = f'LPAPI-2026-03-04-{target}.a'
            for name, length, expected in [('LPAPI.h', *HEADER), (library, size, digest)]:
                data = read_verified(archive, f'{folder}/LPAPI/{name}', length, expected)
                dest = OUTPUT / target / name
                if dest.exists() and dest.read_bytes() != data:
                    raise ValueError(f'{dest} 已有不同版本，请备份后再导入')
                files[dest] = data
    for dest, data in files.items():
        if not dest.exists():
            dest.parent.mkdir(parents=True, exist_ok=True)
            with dest.open('xb') as stream:
                stream.write(data)
    print('LPAPI 真机与模拟器静态库、头文件已校验并放入 vendor/LPAPI。未修改 Xcode 链接配置。')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    stage(parser.parse_args().source)
