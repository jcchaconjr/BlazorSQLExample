[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [string] $ChronoMetraRepository,
    [string] $CompactDirectory,
    [string] $CatalogDirectory,
    [ValidateSet('Debug', 'Release')]
    [string] $Configuration = 'Release',
    [ValidateRange(1024, 65535)]
    [int] $Port = 8920,
    [switch] $PrepareOnly
)

$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$reference = (Resolve-Path -LiteralPath $ChronoMetraRepository).Path
$revision = git -C $reference rev-parse --verify refs/heads/main
if ($LASTEXITCODE -ne 0 -or $revision -notmatch '^[0-9a-f]{40}$') {
    throw 'Pass the ChronoMetra checkout with the approved revision on local main.'
}

$ownerTemp = [Environment]::GetEnvironmentVariable('TEMP', 'User')
if (!$ownerTemp) { $ownerTemp = [IO.Path]::GetTempPath() }
if (!$CompactDirectory) { $CompactDirectory = Join-Path $ownerTemp 'chronometra-52b2-split-decoded-owner-local' }
if (!$CatalogDirectory) { $CatalogDirectory = Join-Path $ownerTemp 'chronometra-60b-browser-resources' }
$planes = @('coverage.a8', 'lcd-inactive.a8')
$metadata = @('catalog.json', 'atlas.json', 'profile.json', 'cyan.json', 'paper.json', 'off.json', 'subtle.json', 'moderate.json', 'stronger.json')
foreach ($file in @($planes | ForEach-Object { Join-Path $CompactDirectory $_ }) + @($metadata | ForEach-Object { Join-Path $CatalogDirectory $_ })) {
    if (!(Test-Path -LiteralPath $file -PathType Leaf)) {
        throw "Missing private resource $file. Generate the expanded Compact catalog using the ChronoMetra private demo guide."
    }
}

$stage = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) "BlazorSQLExample/ChronoMetra/$revision"
$stamp = Join-Path $stage 'ready'
if (!(Test-Path -LiteralPath $stamp -PathType Leaf)) {
    $source = Join-Path $stage 'source'
    $managed = Join-Path $stage 'managed'
    $assets = Join-Path $stage 'assets'
    New-Item -ItemType Directory -Force -Path $source, $managed, $assets | Out-Null
    $archive = Join-Path $source 'source.tar'
    git -C $reference archive --format=tar "--output=$archive" $revision -- src/ChronoMetra.Browser src/ChronoMetra.Browser.Worker src/ChronoMetra.Core samples/ChronoMetra.Browser.BlazorDemo/wwwroot/blazor-reference.js samples/ChronoMetra.Browser.Demo/wwwroot/demo-resources.js samples/ChronoMetra.Browser.Demo/wwwroot/reference-instrument.js
    if ($LASTEXITCODE -ne 0) { throw 'Could not stage the approved ChronoMetra browser sources.' }
    tar.exe -xf $archive -C $source
    if ($LASTEXITCODE -ne 0) { throw 'Could not extract the staged ChronoMetra sources.' }

    dotnet build (Join-Path $source 'src/ChronoMetra.Browser/ChronoMetra.Browser.csproj') -c Release "-p:SourceRevisionId=$revision" -o $managed
    if ($LASTEXITCODE -ne 0) { throw 'Could not build the managed ChronoMetra browser dependency.' }
    dotnet publish (Join-Path $source 'src/ChronoMetra.Browser.Worker/ChronoMetra.Browser.Worker.csproj') -c Release -p:RunAOTCompilation=true "-p:SourceRevisionId=$revision" -o (Join-Path $stage 'worker')
    if ($LASTEXITCODE -ne 0) { throw 'Could not publish the AOT worker. Check the .NET 10 wasm-tools workload.' }

    Copy-Item -LiteralPath (Join-Path $source 'src/ChronoMetra.Browser/BrowserExports.xml') -Destination $managed
    Copy-Item -Path (Join-Path $source 'src/ChronoMetra.Browser/wwwroot/*.js') -Destination $assets
    Copy-Item -LiteralPath (Join-Path $source 'samples/ChronoMetra.Browser.BlazorDemo/wwwroot/blazor-reference.js') -Destination $assets
    foreach ($name in @('demo-resources.js', 'reference-instrument.js')) {
        Copy-Item -LiteralPath (Join-Path $source "samples/ChronoMetra.Browser.Demo/wwwroot/$name") -Destination $assets
    }
    Set-Content -LiteralPath $stamp -Value $revision
}

foreach ($group in @(@{ Path = $CompactDirectory; Target = 'planes'; Names = $planes }, @{ Path = $CatalogDirectory; Target = 'catalog'; Names = $metadata })) {
    $target = Join-Path $stage $group.Target
    New-Item -ItemType Directory -Force -Path $target | Out-Null
    foreach ($name in $group.Names) {
        Copy-Item -LiteralPath (Join-Path $group.Path $name) -Destination $target -Force
    }
}

Write-Host "Private ChronoMetra stage: $stage"
if ($PrepareOnly) { return }

$previousStage = $env:CHRONOMETRA_STAGE
$previousEnvironment = $env:ASPNETCORE_ENVIRONMENT
try {
    $env:CHRONOMETRA_STAGE = $stage
    $env:ASPNETCORE_ENVIRONMENT = 'Development'
    $url = "http://127.0.0.1:$Port"
    Write-Host "Open $url/chronometra after startup. Press Ctrl+C to stop."
    dotnet run --project (Join-Path $repo 'BlazorSQLExample/BlazorSQLExample.csproj') -c $Configuration --no-launch-profile "-p:ArtifactsPath=$stage/sandbox-build" -- --urls $url
    if ($LASTEXITCODE -ne 0) { throw 'The private sandbox did not start.' }
}
finally {
    $env:CHRONOMETRA_STAGE = $previousStage
    $env:ASPNETCORE_ENVIRONMENT = $previousEnvironment
}
