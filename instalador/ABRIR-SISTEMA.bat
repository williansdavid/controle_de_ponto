@echo off
setlocal EnableExtensions

rem =========================================================================
rem  ABRIR O SISTEMA - Controle de Ponto
rem
rem  E o atalho que o usuario ve. Ele NAO instala nada e NAO sobe servico:
rem  apenas (1) confere se o servidor responde e (2) abre o sistema numa
rem  janela de aplicativo, sem abas e sem barra de endereco.
rem
rem ---------------------------------------------------------------------------
rem  POR QUE --app E NAO ABRIR O NAVEGADOR NORMAL
rem
rem  Um ERP aberto como aba de navegador nao parece um sistema: o usuario ve a
rem  barra de endereco, os favoritos, as outras abas. Com --app o mesmo motor
rem  (Edge ou Chrome) abre uma janela sem moldura de navegador, com o icone do
rem  sistema na barra de tarefas. E o mais perto de um .exe nativo sem escrever
rem  um cliente nativo.
rem
rem  Edge ja vem em todo Windows 10/11, entao o padrao e ele. Chrome e so
rem  alternativa se o Edge nao existir.
rem
rem ---------------------------------------------------------------------------
rem  SE O SERVIDOR NAO RESPONDER, ESTE ARQUIVO NAO FALHA EM SILENCIO
rem
rem  Ele tenta iniciar a Tarefa Agendada, espera ate 20s e, se ainda nao
rem  responder, mostra o motivo e o caminho do log. Um atalho que abre uma
rem  pagina em branco e pior que um atalho que diz o que esta errado.
rem =========================================================================

set "PORTA=3000"
set "URL=http://127.0.0.1:%PORTA%/"
set "TAREFA=ControlePonto"

rem ------------------------------------------------------------ servidor no ar?
rem
rem  USA POWERSHELL, NAO CURL.
rem
rem  O curl so existe de forma garantida no Windows 10 a partir da build
rem  1803, e ha maquina de cliente com ele removido por politica. Se o curl
rem  faltasse, `curl ... 2>nul` devolveria errorlevel 9009 e este arquivo
rem  concluiria "servidor fora do ar" com o servidor perfeito.
rem
rem  PowerShell existe em todo Windows 10/11. O comando abaixo devolve saida
rem  0 quando a porta responde 200 e 1 quando nao responde.
set "PS=powershell -NoProfile -ExecutionPolicy Bypass"
set "TESTAR=%PS% -Command "try { $r = Invoke-WebRequest -Uri '%URL%api/ponto/relogio' -UseBasicParsing -TimeoutSec 3; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }""

%TESTAR%
if not errorlevel 1 goto abrir

rem --------------------------------------------- tentar subir pela tarefa agendada
echo.
echo   O servidor nao respondeu. Tentando iniciar...
echo.

schtasks /run /tn "%TAREFA%" >nul 2>&1

set /a TENTATIVAS=0
:esperar
set /a TENTATIVAS+=1
timeout /t 2 /nobreak >nul
%TESTAR%
if not errorlevel 1 goto abrir
if %TENTATIVAS% lss 10 goto esperar

rem ------------------------------------------------------- falhou: explicar
cls
echo ===============================================================
echo   O sistema nao respondeu na porta %PORTA%
echo ===============================================================
echo.
echo   O que verificar, nesta ordem:
echo.
echo   1. A tarefa "%TAREFA%" existe?
echo        schtasks /query /tn "%TAREFA%"
echo.
echo   2. O servico responde?
echo        instalar\STATUS.bat
echo.
echo   3. O log tem a causa?
echo        type dados\servidor.log
echo.
echo   4. O sistema esta instalado nesta pasta?
echo        Procurado: %~dp0
echo.
echo   Se nada disso resolver, rode o INSTALAR.bat de novo.
echo   Ele nao apaga dados.
echo.
pause
exit /b 1

:abrir
rem --------------------------------------------- janela de aplicativo (sem abas)
set "EDGE=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if not exist "%EDGE%" set "EDGE=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"

set "CHROME=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME%" set "CHROME=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME%" set "CHROME=%LocalAppData%\Google\Chrome\Application\chrome.exe"

if exist "%EDGE%" (
    start "" "%EDGE%" --app=%URL% --window-size=1440,900
    exit /b 0
)

if exist "%CHROME%" (
    start "" "%CHROME%" --app=%URL% --window-size=1440,900
    exit /b 0
)

rem --------------------------------------------- sem Edge/Chrome: navegador padrao
rem  Nao e o ideal visualmente, mas abrir e melhor que nao abrir.
start "" "%URL%"
exit /b 0
