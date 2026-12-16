param(
    [ValidateSet("Debug", "Release")]
    [string]$Configuration = "Release",
    [string]$Runtime = "win-x64",
    [string]$Version = "1.1.0",
    [string]$ReleaseTag = "v1.1.0-native.1",
    [switch]$Package,
    [switch]$SkipRendererBuild
)

$ErrorActionPreference = "Stop"
$Version = $Version.Trim()
$versionMatch = [regex]::Match(
    $Version,
    '^(?<major>\d+)\.(?<minor>\d+)\.(?<patch>\d+)(?:\.(?<revision>\d+))?$')
if (-not $versionMatch.Success) {
    throw "-Version must use MAJOR.MINOR.PATCH or MAJOR.MINOR.PATCH.REVISION (for example 1.1.0)."
}

$major = [int]$versionMatch.Groups['major'].Value
$minor = [int]$versionMatch.Groups['minor'].Value
$patch = [int]$versionMatch.Groups['patch'].Value
$revision = 0
if ($versionMatch.Groups['revision'].Success) {
    $revision = [int]$versionMatch.Groups['revision'].Value
}
foreach ($part in @($major, $minor, $patch, $revision)) {
    if ($part -lt 0 -or $part -gt 65534) {
        throw "Version components must be between 0 and 65534."
    }
}

$msixVersion = "$major.$minor.$patch.$revision"
$productVersion = "$major.$minor.$patch"
if ($versionMatch.Groups['revision'].Success) {
    $productVersion = "$productVersion.$revision"
}

$ReleaseTag = $ReleaseTag.Trim()
$releaseTagMatch = [regex]::Match(
    $ReleaseTag,
    '^v(?<major>\d+)\.(?<minor>\d+)\.(?<patch>\d+)-native\.(?<native>\d+)$')
if (-not $releaseTagMatch.Success) {
    throw "-ReleaseTag must use vMAJOR.MINOR.PATCH-native.BUILD (for example v1.1.0-native.1)."
}
$tagMajor = [int]$releaseTagMatch.Groups['major'].Value
$tagMinor = [int]$releaseTagMatch.Groups['minor'].Value
$tagPatch = [int]$releaseTagMatch.Groups['patch'].Value
$tagNative = [int]$releaseTagMatch.Groups['native'].Value
if ($tagMajor -ne $major -or $tagMinor -ne $minor -or $tagPatch -ne $patch) {
    throw "-ReleaseTag $ReleaseTag does not match -Version $productVersion."
}
if ($revision -gt 0 -and $tagNative -ne $revision) {
    throw "-ReleaseTag $ReleaseTag does not match the revision in -Version $productVersion."
}

$versionProperties = @(
    "-p:Version=$productVersion",
    "-p:AssemblyVersion=$msixVersion",
    "-p:FileVersion=$msixVersion",
    "-p:InformationalVersion=$productVersion",
    "-p:InkfinchReleaseTag=$ReleaseTag"
)

$scriptDirectory = Split-Path -Parent $MyInvocation.MyCommand.Path
$repositoryRoot = (Resolve-Path (Join-Path $scriptDirectory "../..")).Path
$appDirectory = Join-Path $scriptDirectory "src/Inkfinch.App"
$projectPath = Join-Path $appDirectory "Inkfinch.App.csproj"
$sourceManifest = Join-Path $appDirectory "Package.appxmanifest"
$rendererIndex = Join-Path $scriptDirectory "../shared/editor/dist/index.html"
$sourceIcon = Join-Path $repositoryRoot "build/icon.png"

if (-not $SkipRendererBuild -or -not (Test-Path $rendererIndex)) {
    Write-Host "Building shared Markdown renderer..."
    Push-Location $repositoryRoot
    try {
        if (-not (Test-Path (Join-Path $repositoryRoot "package.json"))) {
            throw "package.json was not found at $repositoryRoot."
        }

        & npm run build:native:renderer
        if ($LASTEXITCODE -ne 0) {
            throw "Shared renderer build failed with exit code $LASTEXITCODE."
        }
    }
    finally {
        Pop-Location
    }
}

if (-not (Test-Path $rendererIndex)) {
    throw "Shared renderer was not found at $rendererIndex."
}

if (-not (Test-Path $sourceIcon)) {
    throw "Application icon was not found at $sourceIcon."
}

function New-AppLogo {
    param(
        [string]$Source,
        [string]$Destination,
        [int]$Width,
        [int]$Height
    )

    Add-Type -AssemblyName System.Drawing
    $sourceImage = [System.Drawing.Image]::FromFile($Source)
    try {
        $bitmap = [System.Drawing.Bitmap]::new($Width, $Height)
        try {
            $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
            try {
                $graphics.Clear([System.Drawing.Color]::Transparent)
                $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
                $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::HighQuality
                $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
                $scale = [Math]::Min($Width / $sourceImage.Width, $Height / $sourceImage.Height)
                $drawWidth = [int][Math]::Round($sourceImage.Width * $scale)
                $drawHeight = [int][Math]::Round($sourceImage.Height * $scale)
                $x = [int][Math]::Floor(($Width - $drawWidth) / 2)
                $y = [int][Math]::Floor(($Height - $drawHeight) / 2)
                $graphics.DrawImage($sourceImage, $x, $y, $drawWidth, $drawHeight)
                $bitmap.Save($Destination, [System.Drawing.Imaging.ImageFormat]::Png)
            }
            finally {
                $graphics.Dispose()
            }
        }
        finally {
            $bitmap.Dispose()
        }
    }
    finally {
        $sourceImage.Dispose()
    }
}

$assetDirectory = Join-Path $appDirectory "Assets"
New-Item -ItemType Directory -Force -Path $assetDirectory | Out-Null
New-AppLogo -Source $sourceIcon -Destination (Join-Path $assetDirectory "Square44x44Logo.png") -Width 44 -Height 44
New-AppLogo -Source $sourceIcon -Destination (Join-Path $assetDirectory "Square150x150Logo.png") -Width 150 -Height 150
New-AppLogo -Source $sourceIcon -Destination (Join-Path $assetDirectory "Wide310x150Logo.png") -Width 310 -Height 150
New-AppLogo -Source $sourceIcon -Destination (Join-Path $assetDirectory "StoreLogo.png") -Width 50 -Height 50
New-AppLogo -Source $sourceIcon -Destination (Join-Path $assetDirectory "SplashScreen.png") -Width 620 -Height 300

$outputRoot = Join-Path $scriptDirectory "dist"
$portableOutput = Join-Path $outputRoot "Inkfinch"
if (Test-Path $portableOutput) {
    Remove-Item -Recurse -Force $portableOutput
}
New-Item -ItemType Directory -Force -Path $portableOutput | Out-Null

$publishArguments = @(
    "publish",
    $projectPath,
    "-c", $Configuration,
    "-r", $Runtime,
    "--self-contained", "false",
    "-p:WindowsPackageType=None",
    "-p:WindowsAppSDKSelfContained=false",
    "-p:WindowsAppSDKBootstrapAutoInitializeOptions_Default=true",
    "-p:PublishReadyToRun=false",
    "-o", $portableOutput
) + $versionProperties

Write-Host "Publishing unpackaged Inkfinch $productVersion for $Runtime..."
& dotnet @publishArguments
if ($LASTEXITCODE -ne 0) {
    throw "dotnet publish failed with exit code $LASTEXITCODE."
}

$runtimeConfigPath = Join-Path $portableOutput "Inkfinch.runtimeconfig.json"
if (-not (Test-Path $runtimeConfigPath)) {
    throw "Framework-dependent runtime config was not found at $runtimeConfigPath."
}
$runtimeConfig = Get-Content $runtimeConfigPath -Raw | ConvertFrom-Json
if ($null -ne $runtimeConfig.runtimeOptions.includedFrameworks) {
    throw "Inkfinch.runtimeconfig.json includes the .NET runtime instead of referencing it."
}
if (@($runtimeConfig.runtimeOptions.frameworks).Count -eq 0) {
    throw "Inkfinch.runtimeconfig.json does not declare a required .NET framework."
}
if (Test-Path (Join-Path $portableOutput "coreclr.dll")) {
    throw "Portable output unexpectedly contains coreclr.dll."
}
if (Test-Path (Join-Path $portableOutput "Microsoft.ui.xaml.dll")) {
    throw "Portable output unexpectedly contains the Windows App Runtime."
}
if (-not (Test-Path (Join-Path $portableOutput "Microsoft.WindowsAppRuntime.Bootstrap.dll"))) {
    throw "Windows App Runtime bootstrap DLL is missing."
}

$archivePath = Join-Path $outputRoot "Inkfinch-$productVersion-native-$Runtime.zip"
if (Test-Path $archivePath) {
    Remove-Item -Force $archivePath
}
Compress-Archive -Path (Join-Path $portableOutput "*") -DestinationPath $archivePath -CompressionLevel Optimal
Write-Host "Portable build: $portableOutput"
Write-Host "Archive: $archivePath"

if ($Package) {
    if (-not (Test-Path $sourceManifest)) {
        throw "Package manifest was not found at $sourceManifest."
    }

    $msixOutput = Join-Path $outputRoot "msix"
    New-Item -ItemType Directory -Force -Path $msixOutput | Out-Null
    $generatedManifest = Join-Path $msixOutput "Package.generated.appxmanifest"
    $manifestDocument = New-Object System.Xml.XmlDocument
    $manifestDocument.PreserveWhitespace = $true
    $manifestDocument.Load($sourceManifest)
    $manifestRoot = $manifestDocument.DocumentElement
    if ($null -eq $manifestRoot) {
        throw "Package manifest has no root element: $sourceManifest"
    }

    $identityNode = $manifestRoot.SelectSingleNode("*[local-name()='Identity']")
    if ($null -eq $identityNode) {
        throw "Package manifest has no Identity element: $sourceManifest"
    }

    $identityNode.SetAttribute("Version", $msixVersion)
    $manifestDocument.Save($generatedManifest)

    $packageArguments = @(
        "publish",
        $projectPath,
        "-c", $Configuration,
        "-r", $Runtime,
        "--self-contained", "false",
        "-p:WindowsPackageType=MSIX",
        "-p:WindowsAppSDKSelfContained=false",
        "-p:GenerateAppxPackageOnBuild=true",
        "-p:AppxPackageSigningEnabled=false",
        "-p:AppxBundle=Never",
        "-p:AppxPackageDir=$msixOutput",
        "-p:AppxManifestPath=$generatedManifest"
    ) + $versionProperties
    Write-Host "Building MSIX package $msixVersion (unsigned)..."
    & dotnet @packageArguments
    if ($LASTEXITCODE -ne 0) {
        throw "MSIX packaging failed with exit code $LASTEXITCODE."
    }
    Write-Host "MSIX output: $msixOutput"
}
