@echo off
setlocal
cd /d "%~dp0"
if not exist ".local" mkdir ".local"
powershell.exe -NoProfile -Command "python -u infra/check_docker.py 2>&1 | Tee-Object -FilePath '.local/docker-check.log'; exit $LASTEXITCODE"
if errorlevel 1 (
    echo PortfolioIQ Docker verification failed. Review the error above.
    pause
    exit /b 1
)
echo PortfolioIQ Docker verification passed. The disposable stack has been removed.
pause
