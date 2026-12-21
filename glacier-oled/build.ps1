# pack the theme into a .vsix. no vsce needed: a vsix is a zip with two manifests.
param([string]$Out = "$PSScriptRoot\glacier-oled.vsix")
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem

$pkg = Get-Content "$PSScriptRoot\package.json" -Raw | ConvertFrom-Json
$theme = "$PSScriptRoot\themes\glacier-oled.json"
$null = Get-Content $theme -Raw | ConvertFrom-Json  # fail loudly on a broken theme

$manifest = @"
<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">
  <Metadata>
    <Identity Language="en-US" Id="$($pkg.name)" Version="$($pkg.version)" Publisher="$($pkg.publisher)"/>
    <DisplayName>$($pkg.displayName)</DisplayName>
    <Description xml:space="preserve">$($pkg.description)</Description>
    <Categories>Themes</Categories>
    <Properties><Property Id="Microsoft.VisualStudio.Code.Engine" Value="$($pkg.engines.vscode)"/></Properties>
  </Metadata>
  <Installation><InstallationTarget Id="Microsoft.VisualStudio.Code"/></Installation>
  <Dependencies/>
  <Assets><Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/></Assets>
</PackageManifest>
"@
$types = '<?xml version="1.0" encoding="utf-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension=".json" ContentType="application/json"/><Default Extension=".vsixmanifest" ContentType="text/xml"/></Types>'

if (Test-Path $Out) { Remove-Item $Out }
$zip = [IO.Compression.ZipFile]::Open($Out, 'Create')
try {
    foreach ($e in @{ '[Content_Types].xml' = $types; 'extension.vsixmanifest' = $manifest }.GetEnumerator()) {
        $w = New-Object IO.StreamWriter ($zip.CreateEntry($e.Key).Open())
        $w.Write($e.Value); $w.Dispose()
    }
    $null = [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, "$PSScriptRoot\package.json", 'extension/package.json')
    $null = [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip, $theme, 'extension/themes/glacier-oled.json')
} finally { $zip.Dispose() }
$Out
