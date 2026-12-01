@echo off
setlocal EnableExtensions

rem =========================================================================
rem  STATUS - Sistema de Controle de Ponto
rem
rem  Mostra, sem precisar lembrar comando nenhum:
rem    - se a Tarefa Agendada existe e em que estado esta
rem    - quando rodou pela ultima vez e com que resultado
rem    - se a porta 3000 esta respondendo
rem    - as ultimas linhas do log do servidor
rem
rem  Nao precisa de administrador para consultar tarefa e log.
rem =========================================================================

set "DESTINO="

cd /d "%~dp0"

if defined DESTINO (
    set "ALVO=%DESTINO%"
) else (
    set "ALVO=C:\Controle_de_Ponto"
)

set "LOG=%ALVO%\dados\servidor.log"
set "NODE=%ALVO%\runtime\node\node.exe"

title Status do Controle de Ponto

cls
echo.
echo ===============================================================
echo   Sistema de Controle de Ponto - Status
echo ===============================================================
echo.
echo   Instalacao : %ALVO%
if exist "%ALVO%" (echo   Pasta      : existe) else (echo   Pasta      : NAO EXISTE)
if exist "%ALVO%\dados\ponto.db" (echo   Banco      : existe) else (echo   Banco      : NAO EXISTE)
if exist "%NODE%" (
    for /f "tokens=*" %%v in ('"%NODE%" --version 2^>nul') do echo   Node       : %%v
) else (
    echo   Node       : NAO INSTALADO
)
echo.

echo ---------------------------------------------------------------
echo   Tarefa Agendada
echo ---------------------------------------------------------------
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$t = Get-ScheduledTask -TaskName 'ControlePonto' -ErrorAction SilentlyContinue; if (-not $t) { Write-Host '  NAO REGISTRADA' -ForegroundColor Red; exit }; $i = Get-ScheduledTaskInfo -TaskName 'ControlePonto'; Write-Host ('  Estado        : ' + $t.State); Write-Host ('  Ultima vez    : ' + $i.LastRunTime); Write-Host ('  Resultado     : ' + $i.LastTaskResult); Write-Host ('  Proxima vez   : ' + $i.NextRunTime)"

echo.
echo ---------------------------------------------------------------
echo   Porta 3000
echo ---------------------------------------------------------------
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "try { $r = Invoke-WebRequest -Uri 'http://127.0.0.1:3000/api/triagem/resumo?mes=2026-11' -UseBasicParsing -TimeoutSec 4; Write-Host ('  RESPONDENDO (HTTP ' + $r.StatusCode + ')') -ForegroundColor Green } catch { Write-Host '  SEM RESPOSTA' -ForegroundColor Red; Write-Host ('  ' + $_.Exception.Message) -ForegroundColor DarkGray }"

echo.
echo ---------------------------------------------------------------
echo   Ultimas 20 linhas do log
echo ---------------------------------------------------------------
if exist "%LOG%" (
    powershell -NoProfile -ExecutionPolicy Bypass -Command ^
      "Get-Content '%LOG%' -Tail 20 -ErrorAction SilentlyContinue"
) else (
    echo   Log ainda nao existe: %LOG%
    echo   ^(o servidor escreve nele na primeira subida^)
)

echo.
echo ---------------------------------------------------------------
echo.
Read-Host 'Pressione Enter para fechar'