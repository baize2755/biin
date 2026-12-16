[CmdletBinding()]
param(
    [Parameter(Mandatory=$true)][string]$ZipPath,
    [Parameter(Mandatory=$true)][string]$OutputPath,
    [string]$IconPath='',
    [switch]$VerifyOnly
)
$ErrorActionPreference='Stop'
Set-StrictMode -Version Latest
$zip=(Resolve-Path -LiteralPath $ZipPath).Path
if(!$IconPath){$IconPath=Join-Path $PSScriptRoot 'baice.ico'}
$ico=(Resolve-Path -LiteralPath $IconPath).Path
$out=$ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputPath)
if([IO.Path]::GetExtension($out) -ne '.exe' -or $out -eq $zip -or $out -eq $ico) {throw '请指定单独的 .exe 输出路径。'}
if ($zip.Contains(',')) {throw '请放到名称不含英文逗号的文件夹内构建。'}
$compiler=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (!(Test-Path -LiteralPath $compiler)) {throw '需要 Windows x64 和 .NET Framework 4.8。'}
$build=Join-Path $PSScriptRoot ('obj-'+[guid]::NewGuid().ToString('N'))
$idx=Join-Path $build 'payload.sha256'
[void][IO.Directory]::CreateDirectory($build)
[void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($out))
$oldTemp=$env:TEMP
$oldTmp=$env:TMP
$env:TEMP=$build
$env:TMP=$build
try {
    Add-Type -AssemblyName System.IO.Compression

    $utf8=[Text.UTF8Encoding]::new($false,$true)
    $manifest=[IO.StreamWriter]::new($idx,$false,$utf8)
    $zipStream=[IO.File]::OpenRead($zip)
    try {
        $sha=[Security.Cryptography.SHA256]::Create()
        try {
            $sum=[BitConverter]::ToString($sha.ComputeHash($zipStream)).Replace('-','').ToLowerInvariant()
            $zipStream.Position=0
            $manifest.WriteLine($sum)
            $entries=[IO.Compression.ZipArchive]::new($zipStream,[IO.Compression.ZipArchiveMode]::Read,$true,$utf8)
            try {
                $count=0
                $known=@{}
                foreach($item in $entries.Entries) {
                    $relative=$item.FullName.Replace('\','/')
                    if ($relative -match '(^/|(^|/)\.\.?(/|$)|[\x00-\x1F:"?<>*|]|//|[. ](/|$))') {throw '归档包含无效路径。'}
                    if (($item.ExternalAttributes -band 1024) -ne 0 -or (($item.ExternalAttributes -shr 16) -band 61440) -eq 40960) {throw '归档含链接。'}
                    if ($relative.EndsWith('/')) {continue}
                    if ($known.ContainsKey($relative)) {throw '归档有同名文件。'}
                    $known[$relative]=$true
                    $data=$item.Open()
                    try {
                        $h=[BitConverter]::ToString($sha.ComputeHash($data)).Replace('-','').ToLowerInvariant()
                        $manifest.WriteLine($h + [char]9 + $item.Length + [char]9 + $relative)
                    } finally {$data.Dispose()}
                    $count++
                }
                if (!$known.ContainsKey('柏策.exe') -or !($known.ContainsKey('resources/app/package.json') -or $known.ContainsKey('resources/app.asar'))) {
                    throw '请确保 ZIP 根目录直接含有柏策.exe 和 resources/app/package.json 或 resources/app.asar。'
                }
            } finally {$entries.Dispose()}
        } finally {$sha.Dispose()}
        $manifest.Dispose()
        $flags=@('/nologo','/target:winexe','/platform:x64','/langversion:5','/optimize+','/debug-','/codepage:65001',
           '/r:System.Windows.Forms.dll','/r:System.Drawing.dll','/r:System.IO.Compression.dll',
           "/win32icon:$ico","/win32manifest:$PSScriptRoot\client.manifest","/out:$out",
           "/resource:$zip,Biin.Payload","/resource:$idx,Biin.Index",
           "$PSScriptRoot\Package.cs","$PSScriptRoot\Startup.cs")
        & $compiler @flags
        if($LASTEXITCODE -ne 0){throw 'csc 编译失败。'}
    } finally {$manifest.Dispose();$zipStream.Dispose()}
    if($VerifyOnly) {
        $p=Start-Process -FilePath $out -ArgumentList '--verify-archive' -WindowStyle Hidden -PassThru -Wait
        if ($p.ExitCode -ne 0){throw "内嵌归档验证失败，退出码 $($p.ExitCode)。"}
    }
    [pscustomobject]@{Output=$out; PayloadSHA256=$sum; FileCount=$count; Verified=[bool]$VerifyOnly; ExeSHA256=(Get-FileHash -LiteralPath $out -Algorithm SHA256).Hash}
} finally {
    $env:TEMP=$oldTemp
    $env:TMP=$oldTmp
    if([IO.File]::Exists($idx)){[IO.File]::Delete($idx)}
    if([IO.Directory]::GetFileSystemEntries($build).Length -eq 0){[IO.Directory]::Delete($build,$false)}
}
