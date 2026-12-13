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
    & mvn.cmd -f backend/pom.xml verify
    if ($LASTEXITCODE) {throw 'Backend tests or packaging failed.'}
}
if (!$env:PORT) {$env:PORT='8090'}
$url = "http://127.0.0.1:$env:PORT/overview"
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
