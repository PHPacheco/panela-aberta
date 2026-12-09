@echo off
setlocal EnableExtensions DisableDelayedExpansion
title Configurar Gemini - Panela Aberta
pushd "%~dp0" || exit /b 1

if not exist ".dev.vars" (
    powershell.exe -NoProfile -NonInteractive -Command "try { [IO.File]::Copy((Join-Path $PWD.Path '.dev.vars.example'), (Join-Path $PWD.Path '.dev.vars')) } catch { if (-not (Test-Path -LiteralPath '.dev.vars' -PathType Leaf)) { exit 1 } }"
)

if not exist ".dev.vars" (
    echo Nao foi possivel preparar o arquivo .dev.vars.
    popd
    pause
    exit /b 1
)

start "" notepad.exe "%CD%\.dev.vars"
set "PANELA_EXIT=%ERRORLEVEL%"
popd
exit /b %PANELA_EXIT%
