param([switch]$Rebuild, [switch]$OpenBrowser)
$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
$javaPath = $null
$candidates = @($env:JAVA_HOME)
$candidates += @(Get-ChildItem 'C:\Program Files\Eclipse Adoptium','C:\Program Files\Java' -Directory -ErrorAction SilentlyContinue | Sort-Object Name -Descending | ForEach-Object FullName)
foreach ($dir in $candidates) {
    if (!$dir -or !(Test-Path "$dir/release")) {continue}
    $version = Get-Content "$dir/release" | Select-String '^JAVA_VERSION="(\d+)'
    if ($version -and [int]$version.Matches[0].Groups[1].Value -ge 21) {
        $env:JAVA_HOME = $dir
        $javaPath = Join-Path $dir 'bin/java.exe'
        break
    }
}
if (!$javaPath) { throw 'Install JDK 21 or newer and set JAVA_HOME.' }
$jar = 'backend/target/portfolioiq-1.0.0-exec.jar'
if ($Rebuild -or !(Test-Path $jar)) {
    if (!(Test-Path frontend/node_modules/.bin/vite.cmd)) {
        & npm.cmd ci --prefix frontend
        if ($LASTEXITCODE) {throw 'Frontend dependency install failed.'}
    }
    & npm.cmd run build --prefix frontend
    if ($LASTEXITCODE) {throw 'Frontend build failed.'}
    # Keep Maven 3's launcher on an installed LTS runtime when using JDK 24+.
    # Compile and test with the selected project JDK, just like the server.
    $projectJdk = $env:JAVA_HOME
    $toolArgs = @()
    if ($projectJdk -and (Test-Path "$projectJdk/bin/javac.exe") -and
        (Get-Item "$projectJdk/bin/java.exe").VersionInfo.ProductMajorPart -ge 24) {
        $launcher = Get-ChildItem "$env:ProgramFiles/Eclipse Adoptium","$env:ProgramFiles/Java" -Directory -ErrorAction SilentlyContinue |
            Where-Object { (Test-Path "$($_.FullName)/bin/java.exe") -and (Get-Item "$($_.FullName)/bin/java.exe").VersionInfo.ProductMajorPart -in 17,21 } |
            Sort-Object Name -Descending | Select-Object -First 1
        if ($launcher) {
            $env:JAVA_HOME = $launcher.FullName
            $toolArgs = @('-Dmaven.compiler.fork=true', "-Dmaven.compiler.executable=$projectJdk/bin/javac.exe", "-Djvm=$projectJdk/bin/java.exe")
        }
    }
    try { & mvn.cmd @toolArgs -f backend/pom.xml verify }
    finally { $env:JAVA_HOME = $projectJdk }
    if ($LASTEXITCODE) {throw 'Backend tests or packaging failed.'}
}
if (!$env:PORTFOLIO_SECURITY_KEY) {
    $keyPath = Join-Path $PSScriptRoot 'data/security.key'
    if (!(Test-Path $keyPath)) {
        New-Item -ItemType Directory -Path (Split-Path $keyPath) -Force | Out-Null
        $bytes = New-Object byte[] 32
        $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
        try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
        try {
            $stream = [IO.File]::Open($keyPath, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write)
            try {
                $encoded = [Text.Encoding]::ASCII.GetBytes([Convert]::ToBase64String($bytes))
                $stream.Write($encoded, 0, $encoded.Length)
            } finally { $stream.Dispose() }
        } catch [IO.IOException] {
            if (!(Test-Path $keyPath)) { throw }
        }
    }
    $env:PORTFOLIO_SECURITY_KEY = (Get-Content -LiteralPath $keyPath -Raw).Trim()
}
if (!$env:PORT) {$env:PORT='8090'}
$url = "http://localhost:$env:PORT/overview"
if ($OpenBrowser) {
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $archive = [IO.Compression.ZipFile]::OpenRead((Resolve-Path $jar).Path)
    try {
        $reader = [IO.StreamReader]::new($archive.GetEntry('BOOT-INF/classes/static/index.html').Open())
        try { $html = $reader.ReadToEnd() } finally { $reader.Dispose() }
    } finally { $archive.Dispose() }
    $asset = [regex]::Match($html, '/assets/index-[\w-]+\.js').Value
    if (!$asset) { throw 'Missing frontend bundle. Rebuild PortfolioIQ.' }
    $openDashboard = {
        param($address, $bundle, $attempts)
        for ($attempt = 0; $attempt -lt $attempts; $attempt++) {
            if ($attempt -gt 0) { Start-Sleep -Seconds 1 }
            try {
                $response = Invoke-WebRequest -UseBasicParsing -Uri $address -TimeoutSec 2
                $health = Invoke-RestMethod -Uri ([uri]::new([uri]$address, '/api/health')) -TimeoutSec 3
                if ($health.status -ne 'UP') { continue }
            } catch { continue }
            if ($response.Content.Contains($bundle)) {
                Start-Process $address
                return $true
            }
        }
        return $false
    }
    if (& $openDashboard $url $asset 1) { exit 0 }
    $opener = Start-Job -ArgumentList $url,$asset,60 -ScriptBlock $openDashboard
}
Write-Host "PortfolioIQ: $url  Keep this window open. Press Ctrl+C to stop."
try {
    & $javaPath -jar $jar
    $result = $LASTEXITCODE
} finally {
    if ($opener) { Remove-Job $opener -Force -ErrorAction SilentlyContinue }
}
exit $result
