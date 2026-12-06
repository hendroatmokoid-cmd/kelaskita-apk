param(
    [int]$Port = 8484
)

$RootDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$Url = "http://localhost:$Port/"

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($Url)

try {
    $listener.Start()
} catch {
    Write-Host "Port $Port sudah aktif — langsung membuka Emulator di browser..." -ForegroundColor Yellow
    Start-Process "$($Url)emulator.html"
    exit 0
}

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "  KelasKita — Server Emulator Lokal Aktif!" -ForegroundColor Green
Write-Host "  URL : $($Url)emulator.html" -ForegroundColor White
Write-Host "  Firebase Project : aplikasi-guru-siswa" -ForegroundColor Yellow
Write-Host "  Jangan tutup jendela ini selama mencoba Emulator." -ForegroundColor Gray
Write-Host "==========================================================" -ForegroundColor Cyan

Start-Process "$($Url)emulator.html"

$mimeTypes = @{
    ".html" = "text/html; charset=utf-8"
    ".css"  = "text/css; charset=utf-8"
    ".js"   = "application/javascript; charset=utf-8"
    ".json" = "application/json; charset=utf-8"
    ".png"  = "image/png"
    ".jpg"  = "image/jpeg"
    ".jpeg" = "image/jpeg"
    ".svg"  = "image/svg+xml"
    ".ico"  = "image/x-icon"
}

try {
    while ($listener.IsListening) {
        $context = $listener.GetContext()
        $req = $context.Request
        $res = $context.Response

        $relPath = [System.Uri]::UnescapeDataString($req.Url.AbsolutePath.TrimStart('/'))
        if ([string]::IsNullOrWhiteSpace($relPath)) { $relPath = "emulator.html" }
        $fullPath = Join-Path $RootDir ($relPath -replace '/', '\')

        if ((Test-Path $fullPath) -and -not (Get-Item $fullPath).PSIsContainer) {
            $ext = [System.IO.Path]::GetExtension($fullPath).ToLower()
            $res.ContentType = if ($mimeTypes.ContainsKey($ext)) { $mimeTypes[$ext] } else { "application/octet-stream" }
            $res.Headers.Add("Cache-Control", "no-cache")
            $bytes = [System.IO.File]::ReadAllBytes($fullPath)
            $res.ContentLength64 = $bytes.Length
            $res.OutputStream.Write($bytes, 0, $bytes.Length)
        } else {
            $res.StatusCode = 404
            $msg = [System.Text.Encoding]::UTF8.GetBytes("404 Not Found: $relPath")
            $res.OutputStream.Write($msg, 0, $msg.Length)
        }
        $res.OutputStream.Close()
    }
} finally {
    $listener.Stop()
    $listener.Close()
}
