@echo off
rem run project commands with the node runtime available on this pc
setlocal
cd /d "%~dp0" || exit /b 1

rem make node available to npm and the child processes it starts
where.exe /q node.exe
if errorlevel 1 (
  if exist "%ProgramFiles%\nodejs\node.exe" (
    set "PATH=%ProgramFiles%\nodejs;%PATH%"
  ) else if exist "%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe" (
    set "PATH=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin;%PATH%"
  ) else (
    echo Install Node.js 24 with npm and reopen PowerShell to continue. 1>&2
    exit /b 1
  )
)

rem prefer the copy of npm supplied with this workspace
if exist ".tools\package\bin\npm-cli.js" (
  node.exe ".tools\package\bin\npm-cli.js" %*
) else (
  call npm.cmd %*
)
exit /b %errorlevel%
