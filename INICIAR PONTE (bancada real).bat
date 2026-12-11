@echo off
title Ponte USB - Gemeo Digital ID Buzz
cd /d "%~dp0"
set PY=
where py >nul 2>nul && set PY=py -3
if "%PY%"=="" (
  python --version >nul 2>nul && set PY=python
)
if "%PY%"=="" (
  echo.
  echo [ERRO] Python nao encontrado.
  echo Instale o Python ^(python.org^) marcando "Add python.exe to PATH" e abra este arquivo de novo.
  pause
  exit /b 1
)
echo FECHE a IDE do Arduino / Monitor Serial antes de continuar.
echo.
echo Portas encontradas:
%PY% ponte\serial_ws_bridge.py --list
echo.
set /p PORTA=Digite a porta do Uno CENTRAL (ex: COM9) e aperte Enter: 
set MEGA=
set /p MEGA=Porta do MEGA das pilhas (ex: COM10). Se ele nao estiver no PC, so aperte Enter: 
set EXTRA=
if not "%MEGA%"=="" set EXTRA=--mega %MEGA%
echo.
echo Deixe esta janela ABERTA enquanto usa o gemeo. Para parar: Ctrl+C.
%PY% ponte\serial_ws_bridge.py --port %PORTA% %EXTRA% --log eventos.db
pause
