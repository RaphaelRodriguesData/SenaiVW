@echo off
title Teste sem Arduino - backend falso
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
echo Backend falso rodando. Abra o gemeo e clique em "Bancada real".
echo Deixe esta janela aberta. Para parar: Ctrl+C.
%PY% ponte\mock_backend.py
pause
