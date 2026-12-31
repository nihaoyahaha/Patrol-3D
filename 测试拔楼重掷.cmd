@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node.exe >nul 2>nul
if errorlevel 1 (
    echo 请先安装 Node.js 20 或更新版本，然后重新启动游戏。
    pause
    exit /b 1
)
node.exe scripts\serve.mjs 0 --open --uproot
if errorlevel 1 pause
