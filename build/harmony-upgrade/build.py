"""Offline, explicitly selected HarmonyOS 407 -> 504 source migration."""
import base64,hashlib,json,subprocess,sys,zlib
from pathlib import Path
tool=Path(__file__).resolve().parent
repo=tool.parents[1]
base='230e0f1'
root=repo/'mobile/harmony'
old=Path(sys.argv[1]).resolve()
out=Path(sys.argv[2]).resolve()
def sha(b):return hashlib.sha256(b).hexdigest()
def norm(b):
    return b if b.startswith(b'\x89PNG') else b.removeprefix(b'\xef\xbb\xbf').replace(b'\r\n',b'\n')
app=json.loads((root/'AppScope/app.json5').read_bytes())['app']
assert (app['bundleName'],app['versionName'],app['versionCode'])==('com.biin.workspace','0.5.4',504)
assert json.loads((old/'AppScope/app.json5').read_bytes())['app']['versionCode']==407
def git(*args):return subprocess.check_output(['git',*args],cwd=repo)
payload=[]
for path in git('diff','--name-only',base,'HEAD','--','mobile/harmony/AppScope','mobile/harmony/entry/src','mobile/harmony/entry/oh-package.json5','mobile/harmony/oh-package.json5').decode().splitlines():
    p=Path(path).relative_to('mobile/harmony').as_posix()
    assert p.endswith(('.ets','.ts','.png','.json','.json5')) and 'EntryAbility.ets' not in p and 'build-profile' not in p
    expected=(repo/path).read_bytes()
    assert expected==git('show','HEAD:'+path), 'Build only committed sources: '+path
    before=[]
    if (old/p).is_file():
        v=(old/p).read_bytes()
        before.append(sha(norm(v)))
    in_git_base=bool(git('ls-tree','--name-only',base,'--',path).strip())
    if in_git_base:
        before.append(sha(norm(git('show',base+':'+path))))
    payload.append(dict(path=p,added=not in_git_base,previous=sorted(set(before)),hash=sha(norm(expected)),bytes=base64.b64encode(expected).decode()))
payload.sort(key=lambda x:x['path']=='AppScope/app.json5')
assert len(payload)>40 and payload[-1]['path']=='AppScope/app.json5'
data=json.dumps(payload,separators=(',',':')).encode()
c=zlib.compressobj(level=9,wbits=31)
blob=base64.b64encode(c.compress(data)+c.flush()).decode()
html=(tool/'upgrade.html').read_text().replace('/*TOOL*/',(tool/'upgrade.js').read_text()).replace('__GZ__',blob)
out.write_text(html)
print(len(payload),'source targets',len(html),'characters',sha(out.read_bytes()))
