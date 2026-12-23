#!/usr/bin/env python3
"""Verify and stage the Android printer JAR locally, outside the application."""

import argparse
import hashlib
import os
from pathlib import Path
import stat
import tempfile
import zipfile
import zlib


JAR_NAME = 'LPAPI-2026-10-21-R.jar'
DEMO_NAME = f'Demo/LPAPIDemo/libs/{JAR_NAME}'
JAR_SIZE = 440916
JAR_SHA256 = '39c7b7eddfea8035e5cc3e12875e946dc99a73ffb02eb3222da1c46e0c078b5a'
VENDOR = Path(__file__).resolve().parent / 'vendor'
DESTINATION = VENDOR / 'LPAPI' / JAR_NAME


def read_printer_sdk(path: Path) -> bytes:
    if not path.is_file() or path.stat().st_size > 8 * 1024 * 1024:
        raise ValueError('请选择对应版本的原始 Android SDK ZIP')
    with zipfile.ZipFile(path) as archive:
        verified = []
        for name in (JAR_NAME, DEMO_NAME):
            entries = [item for item in archive.infolist() if item.filename == name]
            if len(entries) != 1:
                raise ValueError(f'归档缺少指定文件或有重复条目：{name}')
            entry = entries[0]
            if (entry.orig_filename != name or entry.flag_bits & 1
                    or stat.S_IFMT(entry.external_attr >> 16) not in (0, stat.S_IFREG)
                    or entry.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED)
                    or entry.file_size != JAR_SIZE):
                raise ValueError(f'打印 SDK 条目格式或长度不符：{name}')
            data = archive.read(entry)
            if hashlib.sha256(data).hexdigest() != JAR_SHA256:
                raise ValueError(f'打印 SDK 的 SHA-256 不符：{name}')
            verified.append(data)
    if verified[0] != verified[1]:
        raise ValueError('根目录与示例程序中的打印 SDK 不一致')
    return verified[0]


def stage_printer_sdk(data: bytes) -> None:
    for directory in (VENDOR, DESTINATION.parent):
        directory.mkdir(exist_ok=True)
        if directory.is_symlink() or not directory.is_dir():
            raise ValueError('打印 SDK 目录必须是本地普通目录')
    with tempfile.TemporaryDirectory(prefix='.prepare-', dir=DESTINATION.parent) as staging:
        source = Path(staging) / JAR_NAME
        source.write_bytes(data)
        try:
            os.link(source, DESTINATION)
        except FileExistsError:
            if (DESTINATION.is_symlink() or not DESTINATION.is_file()
                    or DESTINATION.stat().st_size != JAR_SIZE or DESTINATION.read_bytes() != data):
                raise ValueError('已有不同文件或符号链接，请先手动移走后重试') from None


def main() -> None:
    parser = argparse.ArgumentParser(description='离线校验并暂存 Android LPAPI 打印库，不接入应用')
    parser.add_argument('archive', type=Path, help='包含根目录和 Demo 两份 LPAPI 的原始 Android SDK ZIP')
    args = parser.parse_args()
    try:
        stage_printer_sdk(read_printer_sdk(args.archive))
    except (OSError, ValueError, RuntimeError, EOFError, zlib.error, zipfile.BadZipFile) as error:
        parser.exit(1, f'打印 SDK 准备失败：{error}\n')
    print(f'已校验并暂存 vendor/LPAPI/{JAR_NAME}，未接入应用。')


if __name__ == '__main__':
    main()
