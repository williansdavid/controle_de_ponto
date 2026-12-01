@echo off
setlocal EnableExtensions EnableDelayedExpansion

rem =========================================================================
rem  DESINSTALAR - Sistema de Controle de Ponto
rem
rem  POR PADRAO OS DADOS SAO PRESERVADOS.
rem    O banco, os PDFs e o log sao movidos para:
rem      <Destino>-dados-backup
rem    Reinstalar com o mesmo destino e devolver a pasta renomeada
rem    recupera o historico inteiro.
rem
rem  PARA APAGAR TUDO
rem    Edite APAGAR_DADOS para SIM abaixo. Nao ha volta.
rem =========================================================================

rem ---------------------------------------------------------------- ajustes

rem Pasta de instalacao. Vazio = C:\Controle_de_Ponto
set "DESTINO="

rem Apagar banco, PDFs e log junto? SIM ou NAO
set "APAGAR_DADOS=NAO"

rem --------------------------------------------------------- elevacao (UAC)

net session >nul 2>&1
if not "%errorlevel%"=="0" (
    echo.
    echo Solicitando privilegio de administrador...
    echo.
    powershell -NoProfile -ExecutionPolicy Bypass -Command "try { Start-Process -FilePath '%~f0' -Verb RunAs -ErrorAction Stop } catch { Write-Host ''; Write-Host 'Elevacao cancelada.' -ForegroundColor Red; Read-Host 'Pressione Enter para fechar' }"
    exit /b
)

cd /d "%~dp0"

title Desinstalacao do Controle de Ponto

cls
echo.
echo ===============================================================
echo   Sistema de Controle de Ponto - Desinstalacao
echo ===============================================================
echo.

if defined DESTINO (
    set "ALVO=%DESTINO%"
) else (
    set "ALVO=C:\Controle_de_Ponto"
)

echo   Destino : %ALVO%
echo.

if not exist "%ALVO%" (
    echo Nada a fazer: a pasta nao existe.
    echo.
    pause >nul
    exit /b 0
)

echo   O que sera removido:
echo     - A Tarefa Agendada "ControlePonto"
echo     - A aplicacao, o Node portatil e os lancadores
echo.

if /i "%APAGAR_DADOS%"=="SIM" (
    echo   ATENCAO: APAGAR_DADOS=SIM
    echo     O BANCO DE PONTO, OS PDFs E O LOG SERAO APAGADOS.
    echo     NAO HA COMO RECUPERAR.
    echo.
    goto confirmar_apagar
) else (
    echo   Os dados serao PRESERVADOS em:
    echo     %ALVO%-dados-backup
    echo.
    goto confirmar_manter
)

rem ---------------------------------------------------------------------------
rem  ESTE ARQUIVO USA EnableDelayedExpansion
rem
rem  BUG CORRIGIDO EM 01/12/2026 — "digitei s e ele respondeu Cancelado"
rem
rem  `set /p` dentro de bloco entre parenteses grava a variavel, mas
rem  `%RESPOSTA%` ali dentro e expandido quando o BLOCO INTEIRO e analisado,
rem  ANTES de o usuario digitar. O teste comparava uma string vazia e sempre
rem  caia em "Cancelado" — o usuario respondia certo e o script dizia que nao.
rem
rem  Duas saidas: `!RESPOSTA!` (expansao atrasada) ou sair do bloco com goto.
rem  Aqui usamos as duas: goto para o set /p ficar fora de bloco, e
rem  !RESPOSTA! por seguranca caso o bloco volte.
rem ---------------------------------------------------------------------------

:confirmar_apagar
set "RESPOSTA="
set /p "RESPOSTA=Digite APAGAR para confirmar: "
if /i "!RESPOSTA!"=="APAGAR" goto seguir_desinstalacao
echo.
echo Cancelado. Nada foi removido.
echo.
pause >nul
exit /b 0

:confirmar_manter
set "RESPOSTA="
set /p "RESPOSTA=Confirma a desinstalacao? (S/N): "
if /i "!RESPOSTA!"=="S" goto seguir_desinstalacao
echo.
echo Cancelado. Nada foi removido.
echo.
pause >nul
exit /b 0

:seguir_desinstalacao

if not exist "%~dp0desinstalar.ps1" (
    echo.
    echo ERRO: desinstalar.ps1 nao encontrado em %~dp0
    echo.
    pause >nul
    exit /b 1
)

echo.
echo Executando...

if defined DESTINO (
    if /i "%APAGAR_DADOS%"=="SIM" (
        powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0desinstalar.ps1" -Destino "%DESTINO%" -ApagarDados
    ) else (
        powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0desinstalar.ps1" -Destino "%DESTINO%"
    )
) else (
    if /i "%APAGAR_DADOS%"=="SIM" (
        powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0desinstalar.ps1" -ApagarDados
    ) else (
        powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0desinstalar.ps1"
    )
)

set "CODIGO=%errorlevel%"

echo.
if "%CODIGO%"=="0" (
    echo Desinstalacao finalizada.
) else (
    echo Desinstalacao terminou com erro ^(codigo %CODIGO%^).
)

echo.
pause >nul
exit /b %CODIGO%