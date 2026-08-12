$ErrorActionPreference = "Stop"

$projectRoot = Split-Path -Parent $PSScriptRoot
$libraryRoot = Join-Path $projectRoot "library"
$catalogPath = Join-Path $libraryRoot "catalog.json"

if (-not (Test-Path -LiteralPath $libraryRoot)) {
    New-Item -ItemType Directory -Path $libraryRoot -Force | Out-Null
}

function Get-ReadableCharacterCount {
    param([string]$Content)
    $plainText = [regex]::Replace([string]$Content, '(?s)```.*?```', ' ')
    $plainText = [regex]::Replace($plainText, '!\[[^\]]*\]\([^)]+\)', ' ')
    $plainText = [regex]::Replace($plainText, '\[([^\]]+)\]\([^)]+\)', '$1')
    $plainText = [regex]::Replace($plainText, '<[^>]+>', ' ')
    $plainText = [regex]::Replace($plainText, 'https?://\S+', ' ')
    return [regex]::Matches($plainText, '[\p{L}\p{N}]').Count
}

if (Test-Path -LiteralPath $catalogPath) {
    $catalog = Get-Content -LiteralPath $catalogPath -Raw -Encoding UTF8 | ConvertFrom-Json
}
else {
    $catalog = [pscustomobject]@{
        title = "My Novel Shelf"
        description = "Choose a book and continue reading."
        books = @()
    }
}

$totalChapters = 0
$totalWords = 0
$updatedBooks = foreach ($book in @($catalog.books)) {
    $manifestRelative = if ($book.manifest) { [string]$book.manifest } else { "books/$($book.id)/book.json" }
    if ($manifestRelative -notmatch '^books/[^/]+/book\.json$') {
        throw "Book '$($book.id)' must use library/books/<book-id>/book.json."
    }
    $manifestPath = Join-Path $libraryRoot ($manifestRelative -replace '/', '\')
    $bookRoot = Split-Path -Parent $manifestPath
    $chapterRoot = Join-Path $bookRoot "chapters"

    if (-not (Test-Path -LiteralPath $chapterRoot)) {
        New-Item -ItemType Directory -Path $chapterRoot -Force | Out-Null
    }

    $manifest = if (Test-Path -LiteralPath $manifestPath) {
        Get-Content -LiteralPath $manifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
    }
    else { $null }
    $bookTitle = if ($manifest -and $manifest.title) { [string]$manifest.title } elseif ($book.title) { [string]$book.title } else { "Untitled Book" }
    $bookDescription = if ($manifest -and $manifest.description) { [string]$manifest.description } elseif ($book.description) { [string]$book.description } else { "" }
    $readingMode = if ($manifest -and $manifest.readingMode -eq "episodes") { "episodes" } elseif ($book.readingMode -eq "episodes") { "episodes" } else { "continuous" }

    $files = Get-ChildItem -LiteralPath $chapterRoot -File |
        Where-Object { $_.Extension -match '^\.(md|markdown|txt)$' } |
        Sort-Object {
            [regex]::Replace($_.Name, '\d+', {
                param($match)
                $match.Value.PadLeft(12, '0')
            })
        }

    $bookWordCount = 0
    $chapters = foreach ($file in $files) {
        $content = [System.IO.File]::ReadAllText($file.FullName, [System.Text.Encoding]::UTF8)
        $bookWordCount += Get-ReadableCharacterCount -Content $content
        $heading = [regex]::Match($content, '(?m)^#\s+(.+?)\s*$')
        $chapterTitle = if ($heading.Success) {
            $heading.Groups[1].Value -replace '[*_`~]', ''
        }
        else {
            [System.IO.Path]::GetFileNameWithoutExtension($file.Name) -replace '[_-]+', ' '
        }
        [ordered]@{ title = $chapterTitle.Trim(); file = "chapters/$($file.Name)" }
    }

    $manifestOutput = [ordered]@{
        title = $bookTitle
        description = $bookDescription
        readingMode = $readingMode
        chapters = @($chapters)
        wordCount = $bookWordCount
        readingMinutes = if ($bookWordCount) { [Math]::Ceiling($bookWordCount / 500) } else { 0 }
        updatedAt = [DateTime]::UtcNow.ToString("o")
    }
    $manifestDirectory = Split-Path -Parent $manifestPath
    if (-not (Test-Path -LiteralPath $manifestDirectory)) {
        New-Item -ItemType Directory -Path $manifestDirectory -Force | Out-Null
    }
    $manifestJson = $manifestOutput | ConvertTo-Json -Depth 6
    [System.IO.File]::WriteAllText($manifestPath, $manifestJson + [Environment]::NewLine, [System.Text.UTF8Encoding]::new($false))

    $chapterTotal = @($chapters).Count
    $totalChapters += $chapterTotal
    $totalWords += $bookWordCount
    $legacyIds = @($book.legacyIds | Where-Object { -not [string]::IsNullOrWhiteSpace([string]$_) })
    [ordered]@{
        id = [string]$book.id
        legacyIds = $legacyIds
        title = $bookTitle
        description = $bookDescription
        readingMode = $readingMode
        directory = $manifestRelative -replace '/book\.json$', ''
        manifest = $manifestRelative
        cover = if ($book.cover) { [string]$book.cover } else { "" }
        chapterCount = $chapterTotal
        wordCount = $bookWordCount
        readingMinutes = if ($bookWordCount) { [Math]::Ceiling($bookWordCount / 500) } else { 0 }
    }
}

$catalogOutput = [ordered]@{
    title = if ($catalog.title) { [string]$catalog.title } else { "My Novel Shelf" }
    description = if ($catalog.description) { [string]$catalog.description } else { "Choose a book and continue reading." }
    books = @($updatedBooks)
    updatedAt = [DateTime]::UtcNow.ToString("o")
}
$catalogJson = $catalogOutput | ConvertTo-Json -Depth 7
[System.IO.File]::WriteAllText($catalogPath, $catalogJson + [Environment]::NewLine, [System.Text.UTF8Encoding]::new($false))

Write-Host ""
Write-Host "Library catalog updated:" -ForegroundColor Green
Write-Host "  $catalogPath"
Write-Host "  Books: $(@($updatedBooks).Count)"
Write-Host "  Chapters: $totalChapters"
Write-Host "  Readable characters: $totalWords"
