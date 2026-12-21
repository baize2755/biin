"""Exercise only the candidate just built on a clean GitHub-hosted desktop runner."""
import hashlib
import http.client
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from urllib.parse import urlsplit

REPO = Path(__file__).resolve().parents[1]


def smoke(node, payload):
    install = payload / 'install'
    if (install / 'product.txt').read_text('ascii') != 'hub':
        raise RuntimeError('Wrong product')
    for name in ['connect.js', 'connection.cjs', 'launch.cjs', 'connect.css', 'connect.html']:
        expected = (REPO / 'install' / name).read_bytes()
        if name == 'connect.html':
            expected = expected.replace(b'3.5.0</footer>', b'3.6.0</footer>')
        if (install / name).read_bytes() != expected:
            raise RuntimeError('Unexpected payload file ' + name)
    with tempfile.TemporaryDirectory() as home, subprocess.Popen(
        [node, install / 'launch.cjs', '--check-ui'], cwd=payload,
        env={**os.environ, 'HOME': home, 'USERPROFILE': home},
        stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True
    ) as app:
        try:
            line = app.stdout.readline().strip()
            url = urlsplit(line.removeprefix('WINDOW '))
            if not line.startswith('WINDOW ') or url.hostname != '127.0.0.1' or not url.fragment:
                raise RuntimeError('No first connection window')
            connection = http.client.HTTPConnection(url.hostname, url.port, timeout=8)
            connection.request('GET', '/')
            page = connection.getresponse()
            if page.status != 200 or page.read() != (install / 'connect.html').read_bytes():
                raise RuntimeError('Missing installed connection page')
            connection.request('POST', '/info', '{}', {
                'Origin': 'http://' + url.netloc, 'Content-Type': 'application/json', 'X-Biin-Window': url.fragment
            })
            response = connection.getresponse()
            state = json.loads(response.read())
            connection.close()
            if response.status != 200 or state.get('kind') != 'hub' or state.get('config') or state.get('issue'):
                raise RuntimeError('Expected a clean hub profile')
        finally:
            app.communicate('quit\n', timeout=10)
        if app.returncode:
            raise RuntimeError('Desktop bridge shutdown failed')
    print('PASS installed payload matches Git, bundled Node starts the hub connection UI with an empty profile')


def main():
    if os.environ.get('GITHUB_ACTIONS') != 'true' or os.environ.get('RUNNER_ENVIRONMENT') != 'github-hosted':
        raise SystemExit('Only run on an ephemeral GitHub-hosted runner')
    out = Path(os.environ['RUNNER_TEMP']) / 'hub-candidate'
    digest, name = (out / 'SHA256SUMS.txt').read_text('ascii').strip().split('  ')
    artifact = out / name
    if artifact.parent != out or hashlib.sha256(artifact.read_bytes()).hexdigest() != digest:
        raise RuntimeError('Invalid candidate')
    if sys.platform == 'win32':
        app = Path(os.environ['LOCALAPPDATA']) / 'Programs' / 'BiinHub'
        if app.exists():
            raise RuntimeError('Hub already present')
        subprocess.run(['msiexec.exe', '/i', artifact, '/qn', '/norestart'], check=True, timeout=90)
        try:
            if not (app / 'Biin.exe').is_file():
                raise RuntimeError('No tray launcher')
            smoke(app / 'node.exe', app)
        finally:
            subprocess.run(['msiexec.exe', '/x', artifact, '/qn', '/norestart'], check=True, timeout=90)
        if (app / 'Biin.exe').exists():
            raise RuntimeError('Uninstall left the launcher behind')
        print('PASS Windows Installer per-user install and uninstall')
    elif sys.platform == 'darwin':
        with tempfile.TemporaryDirectory() as temp:
            expanded = Path(temp) / 'expanded'
            subprocess.run(['pkgutil', '--expand-full', artifact, expanded], check=True)
            bundle, = expanded.rglob('*.app')
            contents = bundle / 'Contents'
            smoke(contents / 'MacOS/node', contents / 'Resources/payload')
            print('PASS macOS pkgutil full expansion')
    else:
        raise RuntimeError('Expected a native desktop runner')


if __name__ == '__main__':
    main()
