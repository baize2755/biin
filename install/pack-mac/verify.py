"""Check the unsigned cross-built pkg from the outside in. Not a macOS acceptance test."""
from hashlib import sha1,sha256
from pathlib import Path
from io import BytesIO
from struct import unpack_from
import sys
import gzip
import plistlib
import zlib
import xml.etree.ElementTree as ET

import native
import flatpkg


def unpack(path):
    with path.open('rb') as raw:
        magic,hlen,ver,length,size,alg=unpack_from('>4sHHQQI',raw.read(28))
        assert (magic,hlen,ver,alg)==(b'xar!',28,1,1)
        index=raw.read(length)
        heap=raw.tell()
        assert raw.read(20)==sha1(index).digest()
        xml=zlib.decompress(index)
        assert len(xml)==size
        result={}
        for f in ET.fromstring(xml).findall('toc/file'):
            raw.seek(heap+int(f.findtext('data/offset')))
            contents=raw.read(int(f.findtext('data/length')))
            assert len(contents)==int(f.findtext('data/size'))
            for attr in ['archived-checksum','extracted-checksum']:
                assert sha256(contents).hexdigest()==f.findtext('data/'+attr)
            name=f.findtext('name')
            assert name not in result
            result[name]=contents
    assert set(result)=={'Bom','PackageInfo','Payload'}
    return result


def bom(data):
    magic,v,count,start,length,names,size=unpack_from('>8s6I',data)
    assert magic==b'BOMStore' and v==1 and start+length==len(data)
    def block(index):
        assert 0<index<=count
        off,n=unpack_from('>II',data,start+4+8*index)
        assert off+n<=start and off>=names+size
        return data[off:off+n]
    variables={}
    n=unpack_from('>I',data,names)[0]
    cursor=names+4
    for _ in range(n):
        idx,m=unpack_from('>IB',data,cursor)
        cursor+=5
        variables[data[cursor:cursor+m].decode()]=block(idx)
        cursor+=m
    assert cursor==names+size and set(variables)=={'BomInfo','Paths','HLIndex','VIndex','Size64'}
    tree,ver,idx,_,total,_=unpack_from('>4sIIIIB',variables['Paths'])
    assert tree==b'tree' and ver==1
    names_by_id={}
    records={}
    def parse(i):
        b=block(i)
        leaf,n,forward,back=unpack_from('>HHII',b)
        for j in range(n):
            val,key=unpack_from('>II',b,12+8*j)
            if not leaf:
                parse(val)
                continue
            ident,meta=unpack_from('>II',block(val))
            parent=unpack_from('>I',block(key))[0]
            name=block(key)[4:-1].decode()
            path=(names_by_id[parent]+'/'+name if parent>1 else name)
            names_by_id[ident]=path
            kind,_,_,mode,uid,gid,when,size,_,checksum,_=unpack_from('>BBHHIIIIBII',block(meta))
            assert uid==0 and path not in records
            records[path]=(mode,size,checksum)
    parse(idx)
    assert len(records)==total
    return records


def verify(path,expected=None):
    if not __debug__:
        raise RuntimeError('Run Python without -O')
    assert flatpkg.cksum(b'123456789')==930766865
    parts=unpack(path)
    info=ET.fromstring(parts['PackageInfo'])
    assert info.get('install-location')=='/Applications'
    records=bom(parts['Bom'])
    assert len(records)==int(info.find('payload').get('numberOfFiles'))
    expected_map={p:(m,b) for p,m,b in expected} if expected else None
    seen=set()
    with gzip.GzipFile(fileobj=BytesIO(parts['Payload'])) as f:
        while True:
            h=f.read(76)
            assert h[:6]==b'070707'
            mode=int(h[18:24],8)
            size=int(h[65:76],8)
            name=f.read(int(h[59:65],8))
            assert name.endswith(b'\0')
            rel=name[:-1].decode().removeprefix('./')
            if rel=='TRAILER!!!':
                assert not any(f.read())
                break
            assert not rel.startswith('/') and '..' not in rel.split('/')
            assert rel not in seen and not rel.endswith('.exe')
            seen.add(rel)
            data=f.read(size)
            assert len(data)==size
            assert records[rel]==(mode,size,0 if mode&0o40000 else flatpkg.cksum(data))
            if expected_map is not None:
                assert expected_map[rel]==(mode,data)
            if rel.endswith('/Resources/payload/install/product.txt'):
                assert info.get('identifier')=='work.biin.desktop.'+data.decode('utf-8-sig').strip()+'.pkg'
            if rel.endswith('/Contents/Info.plist'):
                plist=plistlib.loads(data)
                assert plist['CFBundleIdentifier']+'.pkg'==info.get('identifier')
                assert plist['CFBundleVersion']==info.get('version')
            if rel.endswith(('/Contents/MacOS/Menu','/Contents/MacOS/node')):
                assert mode==0o100755
                slices=native.split(data)
                if rel.endswith('/node'):
                    from build import NODE
                    for arch,blob in slices.items():
                        assert sha256(blob).hexdigest()==NODE[arch][1]
                del slices
    assert seen==set(records)
    bundle=info.find('bundle').get('path').removeprefix('./')
    for part in ['Info.plist','MacOS/Menu','MacOS/node','Resources/App.icns',
                 'Resources/Node-LICENSE.txt','Resources/payload/install/product.txt','Resources/payload/install/launch.cjs']:
        assert bundle+'/Contents/'+part in seen
    print('PASS',path.name,info.get('version'),len(seen),'paths, XAR, BOM, CPIO, plist, both Mach-O architectures and both Node SHA-256')


if __name__=='__main__':
    for arg in sys.argv[1:]:
        verify(Path(arg))
