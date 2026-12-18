"""Run the SDK's USB module on a local test filesystem. Pass the SDK directory."""
from pathlib import Path
import os, subprocess, sys, tempfile
root=Path(__file__).resolve().parents[1]
sdk=Path(sys.argv[1]).resolve()/'divoom'
inc=[root/'test/native',sdk/'app/source/divoom_app',sdk/'middle/interface']
src=[root/'test/native/driver.c',sdk/'middle/source/cJSON.c',sdk/'middle/source/divoom_base64.c']
with tempfile.TemporaryDirectory(prefix='dial-test-') as build:
    exe=Path(build)/('face-test.exe' if os.name=='nt' else 'face-test')
    if os.name=='nt':
        cmd=['cl','/nologo','/std:c11','/utf-8','/D_CRT_SECURE_NO_WARNINGS',
             *['/I'+str(i) for i in inc],*src,'/Fe:'+str(exe)]
    else:
        cmd=['cc','-std=c11',*['-I'+str(i) for i in inc],*src,'-o',exe,'-lm']
    subprocess.run(cmd,cwd=build,check=True)
    env={**os.environ,'FACE_DRIVER':str(exe)}
    subprocess.run(['node','--test','test/core.test.cjs','test/mcp.test.cjs','test/connection.test.cjs'],
                   check=True,env=env,cwd=root)
    if '--ui' in sys.argv[2:]:
        subprocess.run(['node','test/editor-mcp-flow.cjs'],check=True,env=env,cwd=root)
