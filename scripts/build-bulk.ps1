param([string]$OutDir)
$ErrorActionPreference='Stop'
$src=Join-Path $PSScriptRoot 'bulk-win.cpp'
if(!$OutDir){$OutDir=Join-Path $PSScriptRoot '../native-win'}
if(!(Test-Path -LiteralPath $OutDir)){New-Item -ItemType Directory -Path $OutDir | Out-Null}
$dest=Join-Path $OutDir 'divoom-video.exe'
$vs=Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio/Installer/vswhere.exe'
$base=& $vs -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
$vc=Join-Path $base 'VC/Auxiliary/Build/vcvars64.bat'
Push-Location $OutDir
try {
  if((Test-Path divoom-video.exe) -or (Test-Path bulk-win.obj)){throw 'Choose an empty build directory'}
  & cmd.exe /d /c "call `"$vc`" >nul && cl /nologo /W3 /EHsc /std:c++17 /O2 /MT /utf-8 /Fe:divoom-video.exe `"$src`" setupapi.lib cfgmgr32.lib windowscodecs.lib ole32.lib crypt32.lib"
  if($LASTEXITCODE -ne 0){throw 'Bulk helper build failed'}
  Get-FileHash divoom-video.exe
} finally { Pop-Location }
