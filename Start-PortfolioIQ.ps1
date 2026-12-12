param([switch]$Rebuild)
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
Write-Host "Open http://localhost:$env:PORT once PortfolioApplication has started. Press Ctrl+C to stop."
& $javaPath -jar $jar
exit $LASTEXITCODE
