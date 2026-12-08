@echo off
title Instalar pacotes da ponte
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
echo Usando: %PY%
%PY% --version
echo.
echo Instalando pyserial e websockets a partir da pasta ponte\pacotes (sem internet)...
%PY% -m pip install --no-index --find-links ponte\pacotes pyserial websockets
if errorlevel 1 (
  echo Tentando sem permissao de administrador...
  %PY% -m pip install --user --no-index --find-links ponte\pacotes pyserial websockets
)
if errorlevel 1 (
  echo Tentando pela internet...
  %PY% -m pip install --user pyserial websockets
)
if errorlevel 1 (
  echo.
  echo [ERRO] Nao consegui instalar. Tire uma foto desta tela.
) else (
  echo.
  echo [OK] Pacotes instalados.
)
pause
