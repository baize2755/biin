#!/usr/bin/env python3
"""Install the verified printer SDK locally from a supported source archive."""

import argparse
import hashlib
import os
import tempfile
import zipfile
from pathlib import Path


HAR_NAME = 'dz-lpapi-2.2.0.har'
HAR_MEMBERS = (
    f'LPAPI_HarmonyOS_v2.2.0/{HAR_NAME}',
    f'filmledger-harmony-2.2.3/entry/libs/{HAR_NAME}',
)
HAR_SIZE = 521927
HAR_SHA256 = '84ec3db7f6b9068d06f9f08c3425da0fb74f7ccbd14006605851a4f85cd5b05f'
DESTINATION = Path(__file__).resolve().parent / 'entry' / 'libs' / HAR_NAME


def read_printer_sdk(archive_path: Path) -> bytes:
    with zipfile.ZipFile(archive_path) as archive:
        members = [member for member in archive.infolist() if member.filename in HAR_MEMBERS]
        if not members:
            raise KeyError(HAR_NAME)
        if len(members) != 1:
            raise ValueError('归档内有多个可导入的打印 SDK 条目，请选择单一来源的 ZIP')
        member = members[0]
        if member.file_size != HAR_SIZE:
            raise ValueError('归档内的打印 SDK 长度与已核对版本不同')
        sdk = archive.read(member)
    if hashlib.sha256(sdk).hexdigest() != HAR_SHA256:
        raise ValueError('归档内的打印 SDK SHA-256 与已核对版本不同')
    return sdk


def install_printer_sdk(sdk: bytes) -> None:
    DESTINATION.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='.printer-sdk-', dir=DESTINATION.parent) as staging:
        source = Path(staging) / HAR_NAME
        source.write_bytes(sdk)
        try:
            os.link(source, DESTINATION)
        except FileExistsError:
            if (
                DESTINATION.is_symlink()
                or not DESTINATION.is_file()
                or DESTINATION.stat().st_size != HAR_SIZE
                or DESTINATION.read_bytes() != sdk
            ):
                raise ValueError('本地已有不同的打印 SDK，请先移走该文件') from None


def main() -> None:
    parser = argparse.ArgumentParser(description='从用户提供的鸿蒙源码包安装本机打印 SDK')
    parser.add_argument('archive', type=Path, help='德佟 LPAPI 鸿蒙 SDK 2.2.0 ZIP 或片场账本 2.2.3 源码 ZIP 的路径')
    args = parser.parse_args()
    try:
        install_printer_sdk(read_printer_sdk(args.archive))
    except KeyError:
        parser.exit(1, '归档中找不到指定版本的打印 SDK\n')
    except (OSError, ValueError, zipfile.BadZipFile) as error:
        parser.exit(1, f'打印 SDK 安装失败：{error}\n')
    print(f'已准备本地打印 SDK：entry/libs/{HAR_NAME}')


if __name__ == '__main__':
    main()
