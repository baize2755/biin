"""Build the macOS status item. A macOS host uses its installed Apple SDK."""
import os
from pathlib import Path
import struct
import subprocess
import sys


HERE = Path(__file__).resolve().parent
CPUS = {'x86_64': (0x1000007, 3), 'arm64': (0x100000C, 0)}


def checked_mach(image, arch):
    magic, cpu, sub, kind, count, size, flags, _ = struct.unpack_from('<8I', image)
    assert magic == 0xFEEDFACF and (cpu, sub & 0xffffff) == CPUS[arch] and kind == 2
    off = 32
    commands = set()
    for _ in range(count):
        cmd, n = struct.unpack_from('<II', image, off)
        commands.add(cmd)
        assert 8 <= n <= size
        if cmd == 0x1d:  # LC_CODE_SIGNATURE
            start, length = struct.unpack_from('<II', image, off+8)
            assert start + length <= len(image) and image[start:start+4] == b'\xfa\xde\x0c\xc0'
        if cmd == 0x32:  # LC_BUILD_VERSION
            platform, minimum = struct.unpack_from('<II', image, off+8)
            assert platform == 1 and minimum <= 0x0D0500
        off += n
    assert off == 32+size and {0x1d, 0x80000028, 0x32} <= commands


def universal(images):
    # Fat headers use big endian. Preserve both complete signed binaries verbatim.
    out = bytearray(struct.pack('>II', 0xcafebabe, 2)+bytes(40))
    for i, arch in enumerate(CPUS):
        binary = images[arch]
        checked_mach(binary, arch)
        out.extend(bytes((-len(out)) % 16384))
        struct.pack_into('>5I', out, 8+20*i, *struct.unpack_from('<II', binary, 4), len(out), len(binary), 14)
        out.extend(binary)
    return bytes(out)


def split(image):
    assert struct.unpack_from('>II', image) == (0xcafebabe, 2)
    result = {}
    end = 48
    for i, arch in enumerate(CPUS):
        cpu, sub, offset, n, alignment = struct.unpack_from('>5I', image, 8+20*i)
        assert (cpu,sub & 0xffffff) == CPUS[arch] and offset >= end and offset % (1 << alignment) == 0
        end = offset+n
        assert end <= len(image)
        part = image[offset:end]
        checked_mach(part,arch)
        result[arch] = part
    return result


def sdk_interfaces(directory):
    # Export lists for exactly the public 64-bit APIs used by Menu.m.
    tables = {
        '/usr/lib/libSystem.B.dylib': ['dyld_stub_binder','_setenv','_unsetenv','_umask','_signal'],
        '/usr/lib/libobjc.A.dylib': ['__objc_empty_cache','_objc_alloc','_objc_alloc_init',
            '_objc_autoreleasePoolPush','_objc_autoreleasePoolPop','_objc_msgSend','_objc_retain',
            '_objc_release','_OBJC_CLASS_$_NSObject','_OBJC_METACLASS_$_NSObject'],
    }
    for name, exports in {
        'AppKit': ['Alert', 'Application', 'Menu', 'MenuItem', 'StatusBar'],
        'CoreFoundation': ['___CFConstantStringClassReference'],
        'Foundation': ['Array','Bundle','FileHandle','NotificationCenter','Pipe',
                       'Task','URL','String','_NSHomeDirectory','_NSTaskDidTerminateNotification'],
    }.items():
        version = 'A' if name == 'CoreFoundation' else 'C'
        path = f'/System/Library/Frameworks/{name}.framework/Versions/{version}/{name}'
        tables[path] = [s if s.startswith('_') else '_OBJC_CLASS_$_NS'+s for s in exports]
    targets = '[ x86_64-macos, arm64-macos ]'
    result = []
    for lib, symbols in tables.items():
        tbd = directory / (Path(lib).name+'.tbd')
        tbd.write_text(f"--- !tapi-tbd\ntbd-version: 4\ntargets: {targets}\n"
                       f"install-name: '{lib}'\nexports:\n  - targets: {targets}\n"
                       f"    symbols: [ {', '.join(symbols)} ]\n...\n", encoding='ascii')
        result.append(tbd)
    return result


def launcher(directory, llvm):
    images = {}
    if sys.platform != 'darwin':
        if not llvm:
            raise RuntimeError('Cross builds require --llvm pointing to clang and ld64.lld')
        suffix = '.exe' if os.name == 'nt' else ''
        stubs = sdk_interfaces(directory)
    for arch in CPUS:
        arch_dir = directory / arch
        arch_dir.mkdir()
        output = arch_dir / 'Menu'
        if sys.platform == 'darwin':
            subprocess.run(['xcrun','clang','-arch',arch,'-mmacosx-version-min=13.5',
                            '-Os','-framework','AppKit','-Wl,-adhoc_codesign',HERE/'Menu.m',
                            '-o',output], check=True)
        else:
            obj = arch_dir / 'Menu.o'
            subprocess.run([llvm/('clang'+suffix),'-target',arch+'-apple-macos13.5',
                            '-DBIIN_CROSS','-Os','-Werror','-c',HERE/'Menu.m','-o',obj],check=True)
            subprocess.run([llvm/('ld64.lld'+suffix),'-arch',arch,'-platform_version','macos',
                            '13.5','13.5','-adhoc_codesign',obj,*stubs,'-o',output], check=True)
        images[arch] = output.read_bytes()
    return universal(images)
