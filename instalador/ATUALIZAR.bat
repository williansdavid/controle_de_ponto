@echo off
setlocal EnableExtensions EnableDelayedExpansion

rem =========================================================================
rem  ATUALIZAR - Sistema de Controle de Ponto
rem
rem  COMO USAR
rem    1. Extraia o pacote novo em qualquer pasta - Downloads serve.
rem    2. Duplo clique em ATUALIZAR.bat, dentro da pasta "instalador"
rem       DO PACOTE NOVO. Ele pede elevacao sozinho, via UAC.
rem
rem  POR QUE RODAR DO PACOTE NOVO E NAO DA INSTALACAO
rem    A origem da copia e' a pasta que contem a versao nova. Rodando o .bat
rem    que esta dentro de C:\Controle_de_Ponto, origem e destino seriam a
rem    mesma pasta e nao haveria nada a copiar. O script avisa se isso
rem    acontecer e deixa voce digitar o caminho certo.
rem
rem  O QUE ELE NAO FAZ
rem    Nao mexe na pasta dados, que tem o banco, e nao sobrescreve licenca.ini,
rem    que guarda o CNPJ desta instalacao. Faz backup do banco antes de
rem    qualquer copia, com data e hora no nome da pasta.
rem
rem  NOTA DE IMPLEMENTACAO
rem    O fluxo usa goto em vez de blocos entre parenteses de proposito. Dentro
rem    bloco, %VAR% e' expandido na LEITURA do bloco: ler uma variavel que
rem    o proprio bloco acabou de definir devolveria o valor antigo. Isso ja'
rem    mordeu este projeto antes. Com goto + delayed expansion, o
rem    valor lido e' sempre o atual.
rem =========================================================================

rem ---------------------------------------------------------------- ajustes

rem Pasta de instalacao. Vazio = C:\Controle_de_Ponto
set "DESTINO="

rem Nome da Tarefa Agendada criada pelo instalador
set "NOME_TAREFA=ControlePonto"

set "ORIGEM="
set "ENTRADA="
set "CONFIRMA="

rem ----------------------------------------------------------- elevacao UAC

net session >nul 2>&1
if not "%errorlevel%"=="0" goto ELEVAR

rem ------------------------------------------------------------------------
rem  cd /d "%~dp0" E OBRIGATORIO
rem
rem  O processo elevado nasce em C:\Windows\System32. Sem este cd, o caminho
rem  relativo da versao nova apontaria para a pasta errada e o script diria
rem  "origem invalida" com tudo certo no disco.
rem ------------------------------------------------------------------------
cd /d "%~dp0"

title Atualizacao do Controle de Ponto

if defined DESTINO (
    set "ALVO=%DESTINO%"
) else (
    set "ALVO=C:\Controle_de_Ponto"
)

cls
echo.
echo ===============================================================
echo   Sistema de Controle de Ponto - Atualizacao
echo ===============================================================
echo.
echo   Instalacao : %ALVO%
echo.

rem ------------------------------------------------------- 1) pre-requisitos

if exist "%~dp0atualizar.ps1" goto TEM_PS
echo ERRO: atualizar.ps1 nao encontrado nesta pasta.
echo.
echo       Procurado em: %~dp0atualizar.ps1
echo.
echo       ATUALIZAR.bat e atualizar.ps1 precisam estar juntos, na
echo       mesma pasta "instalador".
echo.
goto FIM_ERRO

:TEM_PS
if exist "%ALVO%\app\backend\src\servidor.js" goto TEM_INSTALACAO
echo ERRO: nao encontrei uma instalacao em %ALVO%
echo.
echo       Este script ATUALIZA um sistema ja instalado. Nao existe
echo       nada para atualizar nessa pasta.
echo.
echo       Para a primeira instalacao use INSTALAR.bat.
echo.
echo       Se o sistema estiver em outra pasta, edite a variavel
echo       DESTINO no topo deste arquivo.
echo.
goto FIM_ERRO

rem ------------------------------------------------------------- 2) origem

:TEM_INSTALACAO
rem Candidato natural: a pasta acima de "instalador" e' a raiz do pacote
rem novo. Cobre o caso normal, que e' rodar a partir do pacote extraido.
for %%i in ("%~dp0..") do set "ORIGEM=%%~fi"

if exist "!ORIGEM!\app\backend\src\servidor.js" goto TEM_ORIGEM

echo   Nao achei a versao nova junto deste arquivo.
echo.
echo   Informe a pasta onde voce extraiu o pacote novo - a pasta que
echo   tem as subpastas app, docs e instalador.
echo.
set "ENTRADA="
set /p "ENTRADA=Caminho da pasta da versao nova: "
if not defined ENTRADA goto CANCELADO

rem %%~fi ja' remove as aspas, caso a pessoa cole o caminho entre aspas
for %%i in ("!ENTRADA!") do set "ORIGEM=%%~fi"
echo.
if not exist "!ORIGEM!\app\backend\src\servidor.js" goto ORIGEM_RUIM

:TEM_ORIGEM
echo   Versao nova: !ORIGEM!
echo.

rem --------------------------------------------------- 3) origem igual destino

if /i not "!ORIGEM!"=="%ALVO%" goto ORIGEM_OK

echo ERRO: a versao nova e a instalacao sao a MESMA pasta.
echo.
echo       %ALVO%
echo.
echo       Isso acontece quando se roda este ATUALIZAR.bat de dentro da
echo       instalacao. Extraia o pacote novo em outra pasta (Downloads
echo       serve) e rode o ATUALIZAR.bat de la.
echo.
echo       Se o pacote novo ja esta no disco, informe o caminho agora.
echo       Deixe vazio para cancelar.
echo.
set "ENTRADA="
set /p "ENTRADA=Caminho da pasta da versao nova: "
if not defined ENTRADA goto CANCELADO

for %%i in ("!ENTRADA!") do set "ORIGEM=%%~fi"
if /i "!ORIGEM!"=="%ALVO%" goto MESMA_PASTA
if not exist "!ORIGEM!\app\backend\src\servidor.js" goto ORIGEM_RUIM
echo.
echo   Versao nova: !ORIGEM!
echo.

rem ---------------------------------------------------------- 4) confirmacao

:ORIGEM_OK
echo ---------------------------------------------------------------
echo   O que vai acontecer
echo ---------------------------------------------------------------
echo.
echo   1. A Tarefa Agendada "%NOME_TAREFA%" e' parada
echo   2. O banco dados\ponto.db e' copiado para dados-backup-AAAAMMDD-HHMMSS
echo   3. As pastas app, docs e instalador sao substituidas
echo   4. licenca.ini e a pasta dados NAO sao tocadas
echo   5. O servidor sobe e a porta 3000 e' testada
echo.
echo   De:   !ORIGEM!
echo   Para: %ALVO%
echo.
echo   Nada foi alterado ainda.
echo.

set "CONFIRMA="
set /p "CONFIRMA=Atualizar agora? (S = sim, qualquer outra tecla cancela): "
if /i not "!CONFIRMA!"=="S" goto CANCELADO

rem ------------------------------------------------------------ 5) execucao

echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0atualizar.ps1" -Origem "!ORIGEM!" -Destino "%ALVO%" -SemPerguntas

set "CODIGO=%errorlevel%"

echo.
echo ===============================================================
if "%CODIGO%"=="0" goto FIM_OK
echo   A atualizacao terminou com ERRO ^(codigo %CODIGO%^).
echo.
echo   O backup do banco feito antes da copia esta em:
echo     %ALVO%\dados-backup-*
echo.
echo   Para ver o estado atual rode: %~dp0STATUS.bat
echo ===============================================================
echo.
echo   Na proxima atualizacao, use o ATUALIZAR.bat que vem DENTRO do
echo   pacote novo, e nao este aqui.
echo.
pause >nul
exit /b %CODIGO%

:FIM_OK
echo   Atualizacao concluida.
echo ===============================================================
echo.
echo   Na proxima atualizacao, use o ATUALIZAR.bat que vem DENTRO do
echo   pacote novo, e nao este aqui.
echo.
pause >nul
exit /b 0

rem ------------------------------------------------------------- saidas

:ORIGEM_RUIM
echo ERRO: !ORIGEM!
echo       nao parece ser o sistema: falta app\backend\src\servidor.js
echo.
goto FIM_ERRO

:MESMA_PASTA
echo.
echo ERRO: continua sendo a mesma pasta. Cancelado.
echo.
goto FIM_ERRO

:CANCELADO
echo.
echo   Cancelado. Nenhum arquivo foi alterado.
echo.
pause >nul
exit /b 0

:FIM_ERRO
pause >nul
exit /b 1

:ELEVAR
echo.
echo Solicitando privilegio de administrador...
echo.
powershell -NoProfile -ExecutionPolicy Bypass -Command "try { Start-Process -FilePath '%~f0' -Verb RunAs -ErrorAction Stop } catch { Write-Host ''; Write-Host 'Elevacao cancelada. Sem administrador nao da para parar a Tarefa Agendada nem copiar os arquivos.' -ForegroundColor Red; Read-Host 'Pressione Enter para fechar' }"
exit /b
