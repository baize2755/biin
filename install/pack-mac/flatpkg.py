"""Small cross-platform, script-free macOS component archive writer.

Format references: XAR 1, POSIX odc, macOS BOMStore.
Only regular files and directories in one .app are supported.
"""
import gzip
from hashlib import sha1, sha256
from io import BytesIO
from pathlib import PurePosixPath as Path
from struct import pack, unpack_from
import xml.etree.ElementTree as ET
import zlib

REVERSE = bytes(int(f'{v:08b}'[::-1], 2) for v in range(256))


def cksum(data):
    # POSIX cksum uses the big-endian CRC-32 polynomial, extended by file length.
    n = len(data)
    tail = n.to_bytes((n.bit_length()+7)//8, 'little')
    state = 0xffffffff
    for i in range(0, n, 4*1024*1024):
        state = zlib.crc32(data[i:i+4*1024*1024].translate(REVERSE), state)
    state = zlib.crc32(tail.translate(REVERSE), state)
    return int.from_bytes(state.to_bytes(4,'little').translate(REVERSE),'big')


def package_info(identifier, title, version, items):
    elem = ET.Element('pkg-info', {
        'format-version':'2', 'identifier':identifier + '.pkg', 'version':version,
        'install-location':'/Applications', 'auth':'root', 'relocatable':'false',
        'generator-version':'Biin '+version, 'postinstall-action':'none',
    })
    size = sum(len(body) for _, _, body in items)
    ET.SubElement(elem,'payload',{'numberOfFiles':str(len(items)),
                                  'installKBytes':str((size+1023)//1024)})
    ET.SubElement(elem, 'bundle', {'path':'./'+title+'.app', 'id':identifier,
        'CFBundleIdentifier':identifier, 'CFBundleShortVersionString':version, 'CFBundleVersion':version})
    for group in ['bundle-version','upgrade-bundle','update-bundle','atomic-update-bundle']:
        node = ET.SubElement(elem,group)
        if group in ['bundle-version','upgrade-bundle']:
            ET.SubElement(node,'bundle',{'id':identifier})
    return ET.tostring(elem,encoding='utf-8',xml_declaration=True)


def build_bom(items, now):
    # Files are in breadth-first, parent-ID and name order, including ".".
    blocks = [b'']
    variables = {}
    def add(data):
        blocks.append(data)
        return len(blocks)-1
    def tree(root,count,size=4096):
        return pack('>4sIIIIB',b'tree',1,root,size,count,0)
    def node(leaf,rows,prev=0,nxt=0):
        return pack('>HHII',int(leaf),len(rows),nxt,prev)+b''.join(
            pack('>II',i,j) for i,j in rows)
    variables['BomInfo'] = add(pack('>7I',1,len(items)+1,1,0,0,0,0))
    ids = {}
    rows = []
    for i, (path, mode, body) in enumerate(items, 1):
        kind = 2 if mode & 0o40000 else 1
        meta = pack('>BBHHIIIIBII',kind,1,3,mode,0,80 if path=='.' else 0,
                    now,len(body),1,cksum(body) if kind==1 else 0,0)
        value = add(pack('>II',i,add(meta)))
        parent = ids[str(Path(path).parent)] if i>1 else 0
        name = Path(path).name if i>1 else '.'
        key = add(pack('>I',parent)+name.encode()+b'\0')
        rows.append((value,key))
        ids[path]=i
    leaves = []
    for i in range(0,len(rows),256):
        slab = rows[i:i+256]
        prev = len(blocks)-1 if i else 0
        nxt = len(blocks)+1 if i+256<len(rows) else 0
        leaves.append((add(node(True,slab,prev,nxt)),slab[-1][1]))
    if len(leaves)>509:
        raise ValueError('Component has too many paths')
    root = leaves[0][0] if len(leaves)==1 else add(node(False,leaves))
    variables['Paths'] = add(tree(root,len(items)))
    variables['HLIndex'] = add(tree(add(node(True,[])),0))
    vtree = add(tree(add(node(True,[])),0,128))
    variables['VIndex'] = add(pack('>IIIB',1,vtree,0,0))
    variables['Size64'] = add(tree(add(node(True,[])),0))
    names = pack('>I',len(variables))+b''.join(
        pack('>IB',v,len(k))+k.encode() for k,v in variables.items())
    offset = 512+len(names)
    table = bytearray(pack('>III',len(blocks),0,0))
    for block in blocks[1:]:
        table += pack('>II',offset,len(block))
        offset += len(block)
    table += bytes(20)  # empty free-list
    header = pack('>8s6I',b'BOMStore',1,len(blocks)-1,offset,len(table),512,len(names))
    return header.ljust(512,b'\0') + names + b''.join(blocks) + table


def cpio(items, now):
    output = BytesIO()
    with gzip.GzipFile(fileobj=output,mode='wb',compresslevel=7,mtime=now) as stream:
        for ino, (path, mode, body) in enumerate(items+[('TRAILER!!!',0,b'')],1):
            name = (path if path in ('.','TRAILER!!!') else './'+path).encode()+b'\0'
            gid = 80 if path=='.' else 0
            header = ('070707'+''.join(f'{v:06o}' for v in (0,ino,mode,0,gid,1,0))+
                      f'{now:011o}{len(name):06o}{len(body):011o}').encode()
            if len(header)!=76:
                raise ValueError('odc field overflow')
            stream.write(header)
            stream.write(name)
            stream.write(body)
        stream.write(bytes((-stream.tell())%512))
    return output.getvalue()


def xar(path, parts):
    root = ET.Element('xar')
    toc = ET.SubElement(root,'toc')
    meta = ET.SubElement(toc,'checksum',{'style':'sha1'})
    ET.SubElement(meta,'offset').text='0'
    ET.SubElement(meta,'size').text='20'
    offset=20
    for i,(key,data) in enumerate(parts.items(),1):
        item = ET.SubElement(toc,'file',{'id':str(i)})
        for prop,value in [('name',key),('type','file'),('mode','0644'),('uid','0'),('gid','0')]:
            ET.SubElement(item,prop).text=value
        stream = ET.SubElement(item,'data')
        ET.SubElement(stream,'length').text=str(len(data))
        ET.SubElement(stream,'offset').text=str(offset)
        ET.SubElement(stream,'size').text=str(len(data))
        ET.SubElement(stream,'encoding',{'style':'application/octet-stream'})
        checksum = sha256(data).hexdigest()
        for attr in ['archived-checksum','extracted-checksum']:
            ET.SubElement(stream,attr,{'style':'sha256'}).text=checksum
        offset+=len(data)
    xml = ET.tostring(root,encoding='utf-8',xml_declaration=True)
    toc_data = zlib.compress(xml)
    # SHA-1 here is a legacy XAR TOC integrity field. Release SHA-256 is separate.
    with path.open('wb') as f:
        f.write(pack('>4sHHQQI',b'xar!',28,1,len(toc_data),len(xml),1))
        f.write(toc_data)
        f.write(sha1(toc_data).digest())
        for value in parts.values():
            f.write(value)
