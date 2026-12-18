"""Build clean, independent application input trees. Never include user data."""
from pathlib import Path
import argparse,shutil,hashlib,re,sys
root=Path(__file__).resolve().parents[1]
PRODUCTS=('cloud','hub','local')
p=argparse.ArgumentParser()
p.add_argument('dest',type=Path)
p.add_argument('--windows',type=Path,help='directory with node.exe and LICENSE')
p.add_argument('--version',default='3.5.2',help='desktop package version')
p.add_argument('--kind',choices=PRODUCTS,help='stage only the selected desktop product')
args=p.parse_args()
if not re.fullmatch(r'(0|[1-9][0-9]{0,4})(\.(0|[1-9][0-9]{0,4})){2}',args.version):
 p.error('--version must be a three-part desktop package version')
major,minor,patch=map(int,args.version.split('.'))
if major>255 or minor>255 or patch>65534:p.error('--version exceeds MSI version limits')
desktop_version=args.version.encode('ascii')
dest=args.dest.resolve()
if dest==root or root in dest.parents:sys.exit('Use a fresh directory outside the repository')
if args.windows:
 win=args.windows.resolve()
 if hashlib.sha256((win/'node.exe').read_bytes()).hexdigest()!='5c976096e04e5c2c1f091938926234cc9fbebfe9787ddd149351b3b0ecc707b5':sys.exit('Unexpected runtime')
 if not (win/'LICENSE').is_file():sys.exit('Missing Node license')
common=['install/'+n for n in ['launch.cjs','connection.cjs','connect.html','connect.css','connect.js','branding.cjs','personalise-windows.ps1']]
local=['start.mjs','package.json']
products=(args.kind,) if args.kind else PRODUCTS
if 'local' in products:
 for area in ['cloud','desktop','lib','tools','network','third-party']:
  for f in sorted((root/area).rglob('*')):
   if f.is_symlink():sys.exit('Symlink: '+f.name)
   if not f.is_file():continue
   if f.name.startswith('.') or f.suffix.lower() in {'.db','.sqlite','.sqlite3','.bak','.pem','.key','.log','.secret','.bin','.flbackup','.env'} or 'node_modules' in f.parts or f.name in ['workspace-plan.json','release-trust.json']:sys.exit('Unexpected file: '+f.name)
   if area=='network' and f.suffix not in ['.mjs']:continue
   if area=='desktop' and f.suffix in ['.ts']:continue
   local.append(f.relative_to(root).as_posix())
for kind in products:
 d=dest/kind
 d.mkdir(parents=True,exist_ok=False)
 for n in common+(local if kind=='local' else []):
  f=d/n
  f.parent.mkdir(parents=True,exist_ok=True)
  shutil.copyfile(root/n,f)
  if n=='install/connect.html':
   f.write_bytes(f.read_bytes().replace(b'3.5.0</footer>',desktop_version+b'</footer>'))
 shutil.copyfile(root/'build'/('hub-icon.png' if kind=='hub' else 'baice-icon.png'),d/'install'/'app-icon.png')
 (d/'install/product.txt').write_text(kind,'ascii')
 if args.windows:
  shutil.copyfile(win/'node.exe',d/'node.exe')
  shutil.copyfile(win/'LICENSE',d/'LICENSE-node.txt')
 print(kind,len(list(d.rglob('*'))))
