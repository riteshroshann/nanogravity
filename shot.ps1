# screenshot the editor window to check a style change. usage: .\shot.ps1 [out.png] [-App Code]
param([string]$Out = "$PWD\shot.png", [string]$App = 'Antigravity*')
Add-Type -AssemblyName System.Drawing
Add-Type @'
using System; using System.Runtime.InteropServices;
public struct RECT { public int L, T, R, B; }
public static class W {
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
}
'@
$null = [W]::SetProcessDPIAware()
$p = Get-Process | Where-Object { $_.ProcessName -like $App -and $_.MainWindowHandle -ne 0 } | Select-Object -First 1
if (-not $p) { throw "no $App window open" }
$null = [W]::SetForegroundWindow($p.MainWindowHandle); Start-Sleep -Milliseconds 400
$r = New-Object RECT; $null = [W]::GetWindowRect($p.MainWindowHandle, [ref]$r)
$bmp = New-Object Drawing.Bitmap ($r.R - $r.L), ($r.B - $r.T)
$g = [Drawing.Graphics]::FromImage($bmp)
$g.CopyFromScreen($r.L, $r.T, 0, 0, $bmp.Size)
$bmp.Save($Out, [Drawing.Imaging.ImageFormat]::Png); $g.Dispose(); $bmp.Dispose()
$Out
