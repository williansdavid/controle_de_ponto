@echo off
setlocal EnableExtensions

rem =========================================================================
rem  GERAR-PACOTE - cria o ZIP de instalacao
rem
rem  Duplo clique neste arquivo e o ZIP aparece ao lado dele, na raiz:
rem      controle-de-ponto-1.0.0.zip
rem
rem  Nao precisa de Node nem de nada instalado: usa o PowerShell, que existe
rem  em todo Windows 10/11.
rem
rem ---------------------------------------------------------------------------
rem  O QUE ELE FAZ
rem
rem  Copia para uma pasta temporaria apenas o que a instalacao precisa, e
rem  compacta. A lista do que fica de fora esta em instalador\gerar-pacote.ps1
rem  e existe por um motivo concreto:
rem
rem    dados\           -> banco de DESENVOLVIMENTO. Tem 6 colaboradores
rem                        ficticios e centenas de marcacoes inventadas.
rem                        Instalar isso no cliente poria "Ana Paula Ribeiro"
rem                        na tela de colaboradores dele.
rem    app\scripts\testar-*  -> suites de teste. Nao fazem parte do produto.
rem    docs\historico\  -> 22 .docx de roadmaps antigos. Peso sem uso.
rem    *.db, *.db-wal   -> estado do SQLite.
rem
rem  Sem essa lista, o ZIP saiu com 384 MB numa das tentativas (o projeto tem
rem  24 MB) porque o script copiava a si mesmo.
rem =========================================================================

cd /d "%~dp0"

title Gerar pacote de instalacao

if not exist "instalador\gerar-pacote.ps1" (
    echo.
    echo ERRO: instalador\gerar-pacote.ps1 nao encontrado.
    echo.
    echo       Este .bat precisa estar na RAIZ do projeto, junto da pasta
    echo       instalador. Pasta atual: %CD%
    echo.
    pause
    exit /b 1
)

powershell -NoProfile -ExecutionPolicy Bypass -File "instalador\gerar-pacote.ps1" %*

set "CODIGO=%errorlevel%"

echo.
if "%CODIGO%"=="0" (
    echo Pacote gerado. O arquivo .zip esta nesta pasta.
) else (
    echo A geracao falhou ^(codigo %CODIGO%^).
    echo Leia as mensagens acima.
)

echo.
echo Pressione qualquer tecla para fechar.
pause >nul
exit /b %CODIGO%
