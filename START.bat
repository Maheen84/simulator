@echo off
cd /d "%~dp0"
start "" cmd /c "timeout /t 15 >nul & start http://localhost:5000"
dotnet run
pause
