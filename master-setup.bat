@echo off
setlocal
cd /d "%~dp0"
title Scratch Agent MCP - Advanced Setup
echo.
echo   [ADVANCED / RISKY] Scratch Agent MCP master setup
echo   This can update MCP client config, create a pairing token,
echo   open the unpacked extension folder, and start a bridge process.
echo.
node "%~dp0scripts\master-setup.mjs" %*
set "EXITCODE=%ERRORLEVEL%"
echo.
if not "%EXITCODE%"=="0" echo   Setup exited with code %EXITCODE%.
pause
exit /b %EXITCODE%
