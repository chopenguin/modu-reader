param(
    [switch]$NoBrowser,
    [int]$Port = 0
)

$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $PSScriptRoot
if ($Port -eq 0) {
    $probe = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0)
    $probe.Start()
    $Port = ([System.Net.IPEndPoint]$probe.LocalEndpoint).Port
    $probe.Stop()
}

$prefix = "http://127.0.0.1:$Port/"
$listener = [System.Net.HttpListener]::new()
$listener.Prefixes.Add($prefix)
$listener.Start()

$mimeTypes = @{
    ".html" = "text/html; charset=utf-8"
    ".css" = "text/css; charset=utf-8"
    ".js" = "text/javascript; charset=utf-8"
    ".json" = "application/json; charset=utf-8"
    ".md" = "text/markdown; charset=utf-8"
    ".txt" = "text/plain; charset=utf-8"
    ".png" = "image/png"
    ".jpg" = "image/jpeg"
    ".jpeg" = "image/jpeg"
    ".gif" = "image/gif"
    ".webp" = "image/webp"
    ".ico" = "image/x-icon"
}

Write-Host ""
Write-Host "Modu local library manager is running:" -ForegroundColor Green
Write-Host "  $($prefix)admin.html"
Write-Host ""
Write-Host "Keep this window open. Press Ctrl+C when finished."

if (-not $NoBrowser) {
    Start-Process "$($prefix)admin.html"
}

try {
    while ($listener.IsListening) {
        $context = $listener.GetContext()
        try {
            $relativePath = [Uri]::UnescapeDataString($context.Request.Url.AbsolutePath.TrimStart('/'))
            if ([string]::IsNullOrWhiteSpace($relativePath)) { $relativePath = "index.html" }

            $requestedPath = [System.IO.Path]::GetFullPath((Join-Path $projectRoot $relativePath))
            $safeRoot = [System.IO.Path]::GetFullPath($projectRoot).TrimEnd('\') + '\'

            if (-not $requestedPath.StartsWith($safeRoot, [StringComparison]::OrdinalIgnoreCase) -or
                -not (Test-Path -LiteralPath $requestedPath -PathType Leaf)) {
                $context.Response.StatusCode = 404
                $context.Response.Close()
                continue
            }

            $extension = [System.IO.Path]::GetExtension($requestedPath).ToLowerInvariant()
            $contentType = if ($mimeTypes.ContainsKey($extension)) { $mimeTypes[$extension] } else { "application/octet-stream" }
            $bytes = [System.IO.File]::ReadAllBytes($requestedPath)

            $context.Response.StatusCode = 200
            $context.Response.ContentType = $contentType
            $context.Response.ContentLength64 = $bytes.Length
            $context.Response.Headers["Cache-Control"] = "no-store"
            $context.Response.Headers["X-Content-Type-Options"] = "nosniff"
            $context.Response.OutputStream.Write($bytes, 0, $bytes.Length)
            $context.Response.OutputStream.Close()
        }
        catch {
            try {
                $context.Response.StatusCode = 500
                $context.Response.Close()
            }
            catch {}
        }
    }
}
finally {
    $listener.Stop()
    $listener.Close()
}
