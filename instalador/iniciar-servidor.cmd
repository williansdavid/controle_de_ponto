@echo off
setlocal EnableExtensions

rem =========================================================================
rem  Lancador do servidor de Controle de Ponto
rem
rem  Chamado pela Tarefa Agendada como SYSTEM no boot.
rem  Nao abrir manualmente em uso normal.
rem
rem ---------------------------------------------------------------------------
rem  O LOG ABRE ANTES DE QUALQUER VERIFICACAO
rem
rem  Na versao anterior o log so era criado DEPOIS de verificar se node.exe e
rem  servidor.js existiam. Se a verificacao falhasse, o erro ia para o stderr
rem  de um processo sem console - ninguem via nada, e o arquivo nem existia.
rem
rem  Ordem invertida de proposito: uma verificacao que falha precisa deixar
rem  registro, e so deixa se o arquivo ja existir.
rem
rem ---------------------------------------------------------------------------
rem  cd /d "%AQUI%.." FIXA O DIRETORIO DE TRABALHO
rem
rem  Processo iniciado pelo Agendador herda C:\Windows\System32 como cwd. O
rem  node resolve o banco por __dirname, entao isso nao quebraria o banco hoje
rem  - mas qualquer caminho relativo futuro quebraria sem aviso.
rem
rem ---------------------------------------------------------------------------
rem  REDIRECIONAMENTO 2>&1
rem
rem  Sem ele, o stack trace do Node (MODULE_NOT_FOUND, erro de sintaxe, porta
rem  ocupada) vai para um stderr que ninguem le. Com ele, o erro fica no log.
rem =========================================================================

rem %~dp0 = pasta DESTE arquivo, com barra no fim. O pai e a raiz da instalacao.
set "AQUI=%~dp0"
cd /d "%AQUI%.."
set "BASE=%CD%"

set "NODE=%BASE%\runtime\node\node.exe"
set "SERVIDOR=%BASE%\app\backend\src\servidor.js"
set "DADOS=%BASE%\dados"
set "LOG=%DADOS%\servidor.log"
set "LOG_ANTIGO=%DADOS%\servidor.anterior.log"

rem ---------------------------------------------------- modo producao
rem NODE_ENV=production DESLIGA as rotas de teste (_teste/relogio), que
rem so existem para a suite automatizada injetar deriva de horario. Sem
rem esta linha o servidor do cliente sobe com a rota ligada: ela exige um
rem segredo gerado no boot, mas nao ha motivo para existir na maquina dele.
rem Ver app/backend/src/rotas/rotas-teste.js (trava 1).
set "NODE_ENV=production"

rem ------------------------------------------------------------- log primeiro

if not exist "%DADOS%" mkdir "%DADOS%" >nul 2>&1

echo. >> "%LOG%"
echo ================================================================ >> "%LOG%"
echo [%date% %time%] iniciando lancador >> "%LOG%"
echo   BASE     : %BASE% >> "%LOG%"
echo   NODE     : %NODE% >> "%LOG%"
echo   SERVIDOR : %SERVIDOR% >> "%LOG%"
echo   CWD      : %CD% >> "%LOG%"

rem Rotacao: acima de 5 MB, o atual vira anterior
if exist "%LOG%" (
    for %%A in ("%LOG%") do (
        if %%~zA GTR 5242880 (
            if exist "%LOG_ANTIGO%" del /q "%LOG_ANTIGO%" >nul 2>&1
            move /y "%LOG%" "%LOG_ANTIGO%" >nul 2>&1
        )
    )
)

rem ------------------------------------------------------------ verificacoes

if not exist "%NODE%" (
    echo [%date% %time%] ERRO: node.exe nao encontrado em "%NODE%" >> "%LOG%"
    exit /b 2
)

if not exist "%SERVIDOR%" (
    echo [%date% %time%] ERRO: servidor.js nao encontrado em "%SERVIDOR%" >> "%LOG%"
    exit /b 3
)

if not exist "%BASE%\app\backend\src\config\banco.js" (
    echo [%date% %time%] ERRO: banco.js ausente. Copia incompleta? >> "%LOG%"
    exit /b 4
)

echo [%date% %time%] verificacoes OK, subindo o servidor >> "%LOG%"

rem -------------------------------------------------------------------- node

"%NODE%" "%SERVIDOR%" >> "%LOG%" 2>&1
set "CODIGO=%ERRORLEVEL%"

echo [%date% %time%] servidor encerrou com codigo %CODIGO% >> "%LOG%"

exit /b %CODIGO%