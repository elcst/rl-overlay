@echo off
cd /d "%~dp0"
where npm >nul 2>nul
if errorlevel 1 (
  echo Node.js n'est pas installe.
  echo Installe la version LTS depuis https://nodejs.org puis relance ce fichier.
  pause
  exit /b
)
set INSTALL=0
if not exist "node_modules\electron\dist\electron.exe" set INSTALL=1
if not exist "node_modules\koffi\package.json" set INSTALL=1
if "%INSTALL%"=="1" (
  echo Installation, ca prend 1 a 2 minutes...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo L'installation a echoue. Envoie une capture de cette fenetre.
    pause
    exit /b
  )
)
start "" "node_modules\electron\dist\electron.exe" .
exit
