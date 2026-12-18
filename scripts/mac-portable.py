"""Build a portable macOS test bundle on a non-Mac host using the official runtime.
Usage: python scripts/mac-portable.py STAGING_DIR arm64 OUTPUT.zip
The native signed DMG release build still uses npm run build:mac on macOS.
"""
import hashlib, json, plistlib, stat, sys, zipfile
from pathlib import Path
base=Path(__file__).resolve().parents[1]
stage,arch,dest=Path(sys.argv[1]),sys.argv[2],Path(sys.argv[3])
if arch not in ('x64','arm64'):
    raise ValueError(arch)
app='Divoom USB Watchface.app/Contents/'
runtime=stage/f'electron-v41.3.0-darwin-{arch}.zip'
checks=json.loads((base/'node_modules/electron/checksums.json').read_text())
assert hashlib.sha256(runtime.read_bytes()).hexdigest()==checks[runtime.name]
deps=stage/f'mac-{arch}/node_modules'
assert (deps/f'@napi-rs/canvas-darwin-{arch}/skia.darwin-{arch}.node').exists()
assert (deps/f'node-hid/prebuilds/HID-darwin-{arch}').exists()
metadata=dict(CFBundleExecutable='Divoom',CFBundleDisplayName='Divoom USB Watchface',
              CFBundleIdentifier='com.divoom.usbwatchface',CFBundleName='Divoom USB Watchface',
              CFBundleVersion='2',CFBundleShortVersionString=json.loads((base/'package.json').read_text())['version'],CFBundlePackageType='APPL',
              CFBundleIconFile='electron.icns',NSHighResolutionCapable=True)
launcher=b'''#!/bin/sh
set -eu
HERE=$(cd "$(dirname "$0")/../Resources" && pwd)
exec "$HERE/Electron.app/Contents/MacOS/Electron" "$HERE/app" "$@"
'''
with zipfile.ZipFile(runtime) as original,zipfile.ZipFile(dest,'x',compression=zipfile.ZIP_DEFLATED,compresslevel=3) as out:
    def put(file,data,mode=0o644):
        item=zipfile.ZipInfo(app+file)
        item.create_system=3
        item.external_attr=(stat.S_IFREG|mode)<<16
        out.writestr(item,data,compress_type=zipfile.ZIP_DEFLATED,compresslevel=3)
    put('Info.plist',plistlib.dumps(metadata))
    put('MacOS/Divoom',launcher,0o755)
    for src in original.infolist():
        name=src.filename
        if name.startswith('Electron.app/') or name in ('LICENSE','LICENSES.chromium.html'):
            content=original.read(src)
            if name=='Electron.app/Contents/Resources/electron.icns':
                put('Resources/electron.icns',content)
            src.filename=app+'Resources/'+name
            out.writestr(src,content,compresslevel=3)
    put('Resources/app/package.json',(base/'package.json').read_bytes())
    for d in [base/'desktop',base/'shared',base/'editor',base/'mcp',deps]:
        for p in d.rglob('*'):
            if not p.is_file() or '.bin' in p.parts:continue
            rel=p.relative_to(d.parent).as_posix()
            if 'node-hid/prebuilds/' in rel and f'HID-darwin-{arch}/' not in rel:continue
            put('Resources/app/'+rel,p.read_bytes(),0o755 if p.suffix=='.node' else 0o644)
with zipfile.ZipFile(dest) as z:
    assert z.testzip() is None
    assert z.getinfo(app+'MacOS/Divoom').external_attr>>16&0o111
    assert z.getinfo(app+'Resources/Electron.app/Contents/MacOS/Electron').external_attr>>16&0o111
    assert any(stat.S_ISLNK(item.external_attr>>16) for item in z.infolist())
    assert z.read(app+'Resources/app/mcp/server.cjs')==(base/'mcp/server.cjs').read_bytes()
print(dest, dest.stat().st_size)
