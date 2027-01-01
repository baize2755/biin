"""Offline, explicitly selected HarmonyOS 407 or 504 -> 505 source migration."""
import base64,hashlib,json,subprocess,sys,zlib
from pathlib import Path
tool=Path(__file__).resolve().parent
repo=tool.parents[1]
bases={407:('230e0f1c512c4aa3a7b49a534415b1220c61cfa1','0.4.7'),
       504:('6580c2eec7ff852c9e35f0aa04473f8cd42988d1','0.5.4')}
# The distributed DevEco 407 archive used the layered icon before Git did.
legacy_manifests={
    'entry/src/main/module.json5':'31bc5fa67eed6adf3c58fac32cf158444f18e70c1de365e528218713a7c266ae',
    'AppScope/app.json5':'6a0280fbef2783d0637378e27fb32c2612aedbd3478d5f103f5a506553f0594d',
}
root=repo/'mobile/harmony'
old=Path(sys.argv[1]).resolve()
out=Path(sys.argv[2]).resolve()
def sha(b):return hashlib.sha256(b).hexdigest()
def norm(b):
    return b if b.startswith(b'\x89PNG') else b.removeprefix(b'\xef\xbb\xbf').replace(b'\r\n',b'\n')
app=json.loads((root/'AppScope/app.json5').read_bytes())['app']
assert (app['bundleName'],app['versionName'],app['versionCode'])==('com.biin.workspace','0.5.5',505)
original=json.loads((old/'AppScope/app.json5').read_bytes())['app']
version=original['versionCode']
base,label=bases[version]
assert (original['bundleName'],original['versionName'])==(app['bundleName'],label)
def git(*args):return subprocess.check_output(['git',*args],cwd=repo)
payload=[]
for path in git('diff','--name-only',base,'HEAD','--','mobile/harmony/AppScope','mobile/harmony/entry/src','mobile/harmony/entry/oh-package.json5','mobile/harmony/oh-package.json5').decode().splitlines():
    p=Path(path).relative_to('mobile/harmony').as_posix()
    assert p.endswith(('.ets','.ts','.png','.json','.json5')) and 'build-profile' not in p
    expected=(repo/path).read_bytes()
    assert expected==git('show','HEAD:'+path), 'Build only committed sources: '+path
    before=[]
    if version==407 and p in legacy_manifests:
        before.append(legacy_manifests[p])
    if version==407 and p.endswith(('.png','layered_image.json')) and (old/p).is_file() and norm((old/p).read_bytes())==norm(expected):
        before.append(sha(norm(expected)))
    in_git_base=bool(git('ls-tree','--name-only',base,'--',path).strip())
    if in_git_base:
        before.append(sha(norm(git('show',base+':'+path))))
    payload.append(dict(path=p,added=not in_git_base,previous=sorted(set(before)),hash=sha(norm(expected)),bytes=base64.b64encode(expected).decode()))
payload.sort(key=lambda x:x['path']=='AppScope/app.json5')
assert len(payload)>=39 and payload[-1]['path']=='AppScope/app.json5'
data=json.dumps(payload,separators=(',',':')).encode()
c=zlib.compressobj(level=9,wbits=31)
blob=base64.b64encode(c.compress(data)+c.flush()).decode()
html=(tool/'upgrade.html').read_text().replace('/*TOOL*/',(tool/'upgrade.js').read_text()).replace('__GZ__',blob)
html=html.replace('__SOURCE_CODE__',str(version)).replace('__SOURCE_NAME__',label)
out.write_text(html)
print(len(payload),'source targets',len(html),'characters',sha(out.read_bytes()))
