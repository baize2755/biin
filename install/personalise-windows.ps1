[CmdletBinding()]
param([Parameter(Mandatory=$true)][string]$Name,[string]$Logo)
# The application, data directory and installer identity remain unchanged; a dedicated
# desktop shortcut presents the workspace brand without altering signed executables.
$ErrorActionPreference='Stop'
$root=Split-Path -Parent $PSScriptRoot
$kind=(Get-Content -LiteralPath (Join-Path $PSScriptRoot 'product.txt') -Raw).Trim()
if($kind -notin @('cloud','local')){throw 'This setup is for independent workspaces.'}
$normalized=$Name.Trim()
if(!$normalized -or $normalized.Length -gt 40 -or $normalized.IndexOfAny([IO.Path]::GetInvalidFileNameChars()) -ge 0 -or $normalized.EndsWith('.') -or $normalized -match '^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)'){throw 'Use a valid name of at most 40 characters.'}
$node=Join-Path $root 'node.exe'; $menu=Join-Path $root 'Biin.exe'
$args=@((Join-Path $PSScriptRoot 'branding.cjs'),'--name',$normalized)
if($Logo){$args+=@('--logo',(Resolve-Path -LiteralPath $Logo).Path)}
& $node @args
if($LASTEXITCODE -ne 0){throw 'Brand setup failed.'}
$desktop=[Environment]::GetFolderPath('Desktop')
$shortcut=Join-Path $desktop ($normalized+'.lnk')
$shell=New-Object -ComObject WScript.Shell
$link=$shell.CreateShortcut($shortcut)
if((Test-Path -LiteralPath $shortcut) -and $link.TargetPath -ne $menu){throw 'A different desktop shortcut with that name already exists.'}
$link.TargetPath=$menu;$link.WorkingDirectory=$root;$link.Description=$normalized+' · 独立工作台'
$icon=Join-Path $env:USERPROFILE ('.biin-desktop\'+$kind+'\brand.ico')
$link.IconLocation=$(if(Test-Path -LiteralPath $icon){$icon+',0'}else{$menu+',0'})
$link.Save()
Write-Output $shortcut
