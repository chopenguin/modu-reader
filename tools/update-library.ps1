$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $PSScriptRoot
$libraryRoot = Join-Path $projectRoot "library"
$chapterRoot = Join-Path $libraryRoot "chapters"
$manifestPath = Join-Path $libraryRoot "library.json"

if (-not (Test-Path -LiteralPath $chapterRoot)) {
    New-Item -ItemType Directory -Path $chapterRoot -Force | Out-Null
}

$title = "My Novel Library"
$description = "Prepared on a computer and ready to read on any device."

if (Test-Path -LiteralPath $manifestPath) {
    try {
        $existing = Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
        if ($existing.title) { $title = [string]$existing.title }
        if ($existing.description) { $description = [string]$existing.description }
    }
    catch {
        Write-Warning "Existing library.json could not be read. Default values will be used."
    }
}

$files = Get-ChildItem -LiteralPath $chapterRoot -File |
    Where-Object { $_.Extension -match '^\.(md|markdown|txt)$' } |
    Sort-Object {
        [regex]::Replace($_.Name, '\d+', {
            param($match)
            $match.Value.PadLeft(12, '0')
        })
    }

$chapters = foreach ($file in $files) {
    $content = [System.IO.File]::ReadAllText($file.FullName, [System.Text.Encoding]::UTF8)
    $heading = [regex]::Match($content, '(?m)^#\s+(.+?)\s*$')
    $chapterTitle = if ($heading.Success) {
        $heading.Groups[1].Value -replace '[*_`~]', ''
    }
    else {
        [System.IO.Path]::GetFileNameWithoutExtension($file.Name) -replace '[_-]+', ' '
    }

    [ordered]@{
        title = $chapterTitle.Trim()
        file = "chapters/$($file.Name)"
    }
}

$manifest = [ordered]@{
    title = $title
    description = $description
    updatedAt = [DateTime]::UtcNow.ToString("o")
    chapters = @($chapters)
}

$json = $manifest | ConvertTo-Json -Depth 5
[System.IO.File]::WriteAllText($manifestPath, $json + [Environment]::NewLine, [System.Text.UTF8Encoding]::new($false))

Write-Host ""
Write-Host "Library manifest updated:" -ForegroundColor Green
Write-Host "  $manifestPath"
Write-Host "  Chapters: $($files.Count)"
