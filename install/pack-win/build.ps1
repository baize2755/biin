[CmdletBinding()]
param(
    [Parameter(Mandatory=$true)][ValidateSet('cloud','local','hub')][string]$Kind,
    [Parameter(Mandatory=$true)][string]$Payload,
    [Parameter(Mandatory=$true)][string]$Output,
    [string]$IconPath='',
    [ValidatePattern('^\d{1,3}\.\d{1,3}\.\d{1,5}$')][string]$Version='3.5.2'
)
Set-StrictMode -Version Latest
$ErrorActionPreference='Stop'
$Kind=$Kind.ToLowerInvariant()
$release=[version]$Version
if($release.Major -gt 255 -or $release.Minor -gt 255 -or $release.Build -gt 65534 -or $release.ToString(3) -ne $Version){throw 'Invalid MSI version'}
$compiler=Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if(!(Test-Path -LiteralPath $compiler)){throw '.NET Framework 4.8 and Windows x64 required.'}
$name=@{cloud='独立工作台云端';hub='柏应管理端';local='独立工作台本地版'}[$Kind]
$folder=@{cloud='BiinCloud';hub='BiinHub';local='BiinLocal'}[$Kind]
$src=(Resolve-Path -LiteralPath $Payload).Path
if(!$IconPath){$IconPath=Join-Path $PSScriptRoot ('..\..\build\'+$(if($Kind -eq 'hub'){'hub-icon.png'}else{'baice-icon.png'}))}
$icon=(Resolve-Path -LiteralPath $IconPath).Path
$file=$ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Output)
$parent=[IO.Path]::GetDirectoryName($file)
if([IO.Path]::GetExtension($file) -ne '.msi' -or (Test-Path -LiteralPath $file)){throw 'Use a new .msi output filename.'}
if($file.StartsWith($src.TrimEnd('\')+'\',[StringComparison]::OrdinalIgnoreCase)){throw 'Build outside the payload directory.'}
[void][IO.Directory]::CreateDirectory($parent)
$parent=(Resolve-Path -LiteralPath $parent).Path
$build=Join-Path $parent ('obj-msi-'+[guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($build)
$oldTemp=$env:TEMP
$oldTmp=$env:TMP
$env:TEMP=$build
$env:TMP=$build
Push-Location -LiteralPath $build
try {
    $ico=Join-Path $build 'client.ico'
    if([IO.Path]::GetExtension($icon) -eq '.ico'){
        [IO.File]::Copy($icon,$ico)
    } else {
        Add-Type -AssemblyName System.Drawing
        $image=[Drawing.Image]::FromFile($icon)
        $writer=[IO.BinaryWriter]::new([IO.File]::Create($ico))
        try {
            $sizes=@(16,24,32,48,64,128,256)
            $images=[Collections.Generic.List[byte[]]]::new()
            $writer.Write([uint16]0)
            $writer.Write([uint16]1)
            $writer.Write([uint16]$sizes.Count)
            $offset=6+16*$sizes.Count
            foreach($size in $sizes){
                $bitmap=[Drawing.Bitmap]::new($size,$size)
                $graphics=[Drawing.Graphics]::FromImage($bitmap)
                $stream=[IO.MemoryStream]::new()
                try {
                    $graphics.InterpolationMode=[Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
                    $graphics.DrawImage($image,0,0,$size,$size)
                    $bitmap.Save($stream,[Drawing.Imaging.ImageFormat]::Png)
                    $images.Add($stream.ToArray())
                    $writer.Write([byte]($size % 256))
                    $writer.Write([byte]($size % 256))
                    $writer.Write([uint16]0)
                    $writer.Write([uint16]1)
                    $writer.Write([uint16]32)
                    $writer.Write([uint32]$stream.Length)
                    $writer.Write([uint32]$offset)
                    $offset+=$stream.Length
                } finally { $graphics.Dispose();$bitmap.Dispose();$stream.Dispose() }
            }
            foreach($png in $images){$writer.Write([byte[]]$png)}
        } finally { $writer.Dispose();$image.Dispose() }
    }
    $about=@"
using System.Reflection;
[assembly: AssemblyTitle("$name")]
[assembly: AssemblyProduct("$name")]
[assembly: AssemblyCompany("Biin")]
[assembly: AssemblyVersion("$Version.0")]
[assembly: AssemblyFileVersion("$Version.0")]
namespace Biin { static class Product {
    internal static readonly string Name="$name", Id="$Kind";
} }
"@
    [IO.File]::WriteAllText((Join-Path $build 'About.cs'),$about,[Text.UTF8Encoding]::new($true))
    $flags=@('/nologo','/target:winexe','/platform:x64','/langversion:5','/optimize+','/debug-','/codepage:65001',
           '/r:System.Windows.Forms.dll','/r:System.Drawing.dll','/win32icon:client.ico',
           "/win32manifest:$PSScriptRoot\host.manifest",'/out:Biin.exe','About.cs',"$PSScriptRoot\TrayHost.cs")
    & $compiler @flags
    if($LASTEXITCODE -ne 0){throw 'Client compilation failed.'}
    $builder=@('/nologo','/target:exe','/platform:x64','/langversion:5','/optimize+','/debug-','/codepage:65001',
           '/out:Builder.exe',"$PSScriptRoot\Database.cs","$PSScriptRoot\InstallTables.cs","$PSScriptRoot\BuildMsi.cs")
    & $compiler @builder
    if($LASTEXITCODE -ne 0){throw 'MSI compiler build failed.'}
    & (Join-Path $build 'Builder.exe') $Kind $Version $name $folder $src
    if($LASTEXITCODE -ne 0){throw 'MSI build or verification failed.'}
    [IO.File]::Move((Join-Path $build 'client.msi'),$file)
    [pscustomobject]@{Product=$name;Version=$Version;Path=$file;Bytes=(Get-Item -LiteralPath $file).Length;SHA256=(Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash}
} finally {
    Pop-Location
    $env:TEMP=$oldTemp
    $env:TMP=$oldTmp
    $resolved=(Resolve-Path -LiteralPath $build).Path
    if([IO.Path]::GetDirectoryName($resolved) -eq $parent -and [IO.Path]::GetFileName($resolved) -match '^obj-msi-[0-9a-f]{32}$' -and
       !((Get-Item -LiteralPath $resolved).Attributes -band [IO.FileAttributes]::ReparsePoint)){
        Remove-Item -LiteralPath $resolved -Force -Recurse
    }
}
