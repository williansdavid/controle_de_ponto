@echo off
setlocal EnableExtensions

rem =========================================================================
rem  INSTALAR - Sistema de Controle de Ponto
rem
rem  COMO USAR
rem    Duplo clique. Ele pede elevacao sozinho (UAC).
rem    Se preferir: botao direito > "Executar como administrador".
rem
rem  POR QUE ELE SE ELEVA SOZINHO
rem    A Tarefa Agendada no boot exige privilegio de administrador.
rem    Sem elevacao, o instalar.ps1 aborta no primeiro passo.
rem
rem  PARA INSTALAR EM OUTRA PASTA
rem    Edite a variavel DESTINO abaixo. Deixe vazio para o padrao.
rem =========================================================================

rem ---------------------------------------------------------------- ajustes

rem Pasta de instalacao. Vazio = C:\Controle_de_Ponto
set "DESTINO="

rem --------------------------------------------------------- elevacao (UAC)

net session >nul 2>&1
if not "%errorlevel%"=="0" (
    echo.
    echo Solicitando privilegio de administrador...
    echo.
    powershell -NoProfile -ExecutionPolicy Bypass -Command "try { Start-Process -FilePath '%~f0' -Verb RunAs -ErrorAction Stop } catch { Write-Host ''; Write-Host 'Elevacao cancelada. Sem administrador o instalador nao roda.' -ForegroundColor Red; Read-Host 'Pressione Enter para fechar' }"
    exit /b
)

rem ------------------------------------------------------------------------
rem  cd /d "%~dp0" E OBRIGATORIO
rem
rem  O Windows inicia o processo elevado em C:\Windows\System32. Sem este cd,
rem  o instalar.ps1 procuraria a pasta do projeto no lugar errado e falharia
rem  com "origem invalida", mesmo com tudo certo no disco.
rem ------------------------------------------------------------------------
cd /d "%~dp0"

title Instalacao do Controle de Ponto

cls
echo.
echo ===============================================================
echo   Sistema de Controle de Ponto - Instalacao
echo ===============================================================
echo.
echo   Pasta do instalador : %CD%

if defined DESTINO (
    echo   Destino             : %DESTINO%
) else (
    echo   Destino             : C:\Controle_de_Ponto  ^(padrao^)
)
echo.

if not exist "%~dp0instalar.ps1" (
    echo ERRO: instalar.ps1 nao encontrado nesta pasta.
    echo.
    echo       Procurado em: %~dp0instalar.ps1
    echo.
    echo       Os arquivos INSTALAR.bat, DESINSTALAR.bat e instalar.ps1
    echo       precisam estar juntos, na mesma pasta "instalador".
    echo.
    Read-Host 'Pressione Enter para fechar'
    exit /b 1
)

rem ------------------------------------------------------------------------
rem  -ExecutionPolicy Bypass escopa a decisao AO ESTE PROCESSO.
rem
rem  Sem isso, uma maquina com politica "Restricted" recusa rodar o .ps1, e
rem  o usuario precisa lembrar de rodar Set-ExecutionPolicy antes. Bypass no
rem  processo resolve sem alterar a politica do sistema inteiro - que seria
rem  uma mudanca de seguranca que o instalador nao deve fazer sozinho.
rem ------------------------------------------------------------------------

if defined DESTINO (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0instalar.ps1" -Destino "%DESTINO%"
) else (
    powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0instalar.ps1"
)

set "CODIGO=%errorlevel%"

echo.
if "%CODIGO%"=="0" (
    echo Instalacao finalizada.
) else (
    echo Instalacao terminou com erro ^(codigo %CODIGO%^).
    echo Leia as mensagens acima. Nada foi apagado.
)

echo.
Read-Host 'Pressione Enter para fechar'
exit /b %CODIGO%