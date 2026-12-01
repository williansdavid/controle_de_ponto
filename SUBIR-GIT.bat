@echo off
setlocal EnableExtensions EnableDelayedExpansion
title Subir para o GitHub - Controle de Ponto
color 0B

REM =====================================================================
REM  SUBIR-GIT.BAT
REM  Publica o projeto Controle de Ponto no GitHub.
REM
REM  Uso:
REM    SUBIR-GIT.BAT                      -> mensagem de commit automatica
REM    SUBIR-GIT.BAT "mensagem qualquer"  -> usa a sua mensagem
REM
REM  O script NAO guarda senha nem token. O Git pede na hora do push.
REM  Na primeira vez o Windows abre uma janela de login do GitHub.
REM =====================================================================

set "PROJETO=C:\sistema\Controle_de_Ponto"
set "REPO_URL=https://github.com/williansdavid/controle_de_ponto.git"
set "BRANCH=main"
set "LOG=%~dp0subir-git.log"

echo.
echo ==========================================================
echo   CONTROLE DE PONTO  --  publicacao no GitHub
echo ==========================================================
echo.

REM ----------------------------------------------------------- 1. pasta
if not exist "%PROJETO%\" (
    echo [ERRO] Pasta do projeto nao encontrada:
    echo        %PROJETO%
    echo        Ajuste a variavel PROJETO no topo deste .bat.
    goto :erro
)
cd /d "%PROJETO%"
echo Pasta .....: %PROJETO%

REM ----------------------------------------------------------- 2. git
where git >nul 2>&1
if errorlevel 1 (
    echo [ERRO] Git nao encontrado no PATH.
    echo        Instale em https://git-scm.com/download/win
    goto :erro
)
for /f "usebackq delims=" %%v in (`git --version`) do echo Git .......: %%v

REM ----------------------------------------------------------- 3. identidade
git config user.name >nul 2>&1
if errorlevel 1 (
    echo.
    echo [ERRO] user.name nao configurado. Rode uma vez:
    echo        git config --global user.name "Seu Nome"
    goto :erro
)
git config user.email >nul 2>&1
if errorlevel 1 (
    echo.
    echo [ERRO] user.email nao configurado. Rode uma vez:
    echo        git config --global user.email "seu@email.com"
    goto :erro
)
for /f "usebackq delims=" %%n in (`git config user.name`) do echo Autor .....: %%n

REM ----------------------------------------------------------- 4. .gitignore
if exist ".gitignore" goto :tem_gitignore

echo.
echo Criando .gitignore...

> ".gitignore" echo # ---- Banco e dados de execucao -------------------------
>> ".gitignore" echo dados/
>> ".gitignore" echo *.db
>> ".gitignore" echo *.db-journal
>> ".gitignore" echo *.db-wal
>> ".gitignore" echo *.db-shm
>> ".gitignore" echo *.sqlite
>> ".gitignore" echo *.sqlite3
>> ".gitignore" echo.
>> ".gitignore" echo # ---- Segredos ------------------------------------------
>> ".gitignore" echo .segredo-teste
>> ".gitignore" echo .env
>> ".gitignore" echo *.key
>> ".gitignore" echo *.pem
>> ".gitignore" echo.
>> ".gitignore" echo # ---- Espelhos em PDF gerados ---------------------------
>> ".gitignore" echo app/dados/relatorios/
>> ".gitignore" echo relatorios/
>> ".gitignore" echo.
>> ".gitignore" echo # ---- Runtime e dependencias ----------------------------
>> ".gitignore" echo node_modules/
>> ".gitignore" echo runtime/
>> ".gitignore" echo.
>> ".gitignore" echo # ---- Logs ----------------------------------------------
>> ".gitignore" echo *.log
>> ".gitignore" echo npm-debug.log*
>> ".gitignore" echo.
>> ".gitignore" echo # ---- Sistema -------------------------------------------
>> ".gitignore" echo Thumbs.db
>> ".gitignore" echo desktop.ini
>> ".gitignore" echo.
>> ".gitignore" echo # ---- Editores ------------------------------------------
>> ".gitignore" echo .vscode/
>> ".gitignore" echo .idea/
>> ".gitignore" echo *.swp
>> ".gitignore" echo.
>> ".gitignore" echo # ---- Temporarios ---------------------------------------
>> ".gitignore" echo *.tmp
>> ".gitignore" echo *.bak
>> ".gitignore" echo ~$*

echo   .gitignore criado.
goto :gitignore_ok

:tem_gitignore
echo .gitignore .: existente, mantido.

:gitignore_ok

REM ----------------------------------------------------------- 5. repositorio
set "JA_ERA_REPO=0"
git rev-parse --is-inside-work-tree >nul 2>&1
if not errorlevel 1 set "JA_ERA_REPO=1"

if "%JA_ERA_REPO%"=="1" (
    echo Repositorio : ja inicializado
) else (
    echo Repositorio : criando...
    git init >nul 2>&1
    if errorlevel 1 (
        echo [ERRO] Falha ao criar o repositorio local.
        goto :erro
    )
    echo Repositorio : criado
)

REM ------------------------------------------------- 5.1 dados/ ja versionado?
git rev-parse --is-inside-work-tree >nul 2>&1
if errorlevel 1 goto :sem_dados_versionados

git ls-files --error-unmatch dados >nul 2>&1
if errorlevel 1 goto :sem_dados_versionados

echo.
echo [ATENCAO] A pasta dados/ JA esta versionada em commits anteriores.
echo           O .gitignore sozinho NAO remove o que ja foi rastreado.
echo           O banco contem nome, matricula e senha_hash de pessoas reais.
echo.
choice /c SN /n /m "Remover dados/ do versionamento agora (mantem os arquivos em disco)? [S/N] "
if errorlevel 2 (
    echo   Mantido. Os dados serao publicados no repositorio.
) else (
    git rm -r --cached dados >nul 2>&1
    echo   dados/ removido do indice. Os arquivos continuam no disco.
    echo   O commit abaixo registra essa remocao.
)

:sem_dados_versionados

REM ----------------------------------------------------------- 6. README
if exist "README.md" goto :tem_readme
> "README.md" echo # Controle de Ponto
>> "README.md" echo.
>> "README.md" echo Sistema de registro de jornada.
>> "README.md" echo.
>> "README.md" echo Node puro, sem dependencia externa. Banco SQLite em dados/.
echo README .....: criado
goto :readme_ok

:tem_readme
echo README .....: existente, mantido

:readme_ok

REM ----------------------------------------------------------- 7. stage
echo.
echo Preparando arquivos...
git add -A
if errorlevel 1 (
    echo [ERRO] Falha no git add.
    goto :erro
)

git diff --cached --quiet
if not errorlevel 1 (
    echo.
    echo Nada novo para commitar. O repositorio local ja esta atualizado.
    goto :pular_commit
)

REM ----------------------------------------------------------- 8. commit
set "MSG=%~1"
if "%MSG%"=="" set "MSG=Atualizacao do projeto - %DATE% %TIME%"

echo.
echo Commit: %MSG%
git commit -m "%MSG%"
if errorlevel 1 (
    echo [ERRO] Falha no commit.
    goto :erro
)

:pular_commit

REM ----------------------------------------------------------- 9. branch
git symbolic-ref --short HEAD >nul 2>&1
if errorlevel 1 goto :sem_branch
for /f "usebackq delims=" %%b in (`git symbolic-ref --short HEAD`) do set "BRANCH_ATUAL=%%b"
if /i "!BRANCH_ATUAL!"=="%BRANCH%" goto :branch_ok
echo Branch .....: renomeando "!BRANCH_ATUAL!" para %BRANCH%
git branch -M %BRANCH%
if errorlevel 1 (
    echo [ERRO] Falha ao renomear a branch para %BRANCH%.
    goto :erro
)
goto :branch_ok

:sem_branch
echo [AVISO] Nenhum commit existe ainda. Branch sera definida no primeiro commit.

:branch_ok

REM ----------------------------------------------------------- 10. remote
git remote get-url origin >nul 2>&1
if errorlevel 1 (
    git remote add origin "%REPO_URL%"
    if errorlevel 1 (
        echo [ERRO] Falha ao adicionar o remote origin.
        goto :erro
    )
    echo Remote .....: origin adicionado
) else (
    for /f "usebackq delims=" %%u in (`git remote get-url origin`) do set "URL_ATUAL=%%u"
    if /i "!URL_ATUAL!"=="%REPO_URL%" (
        echo Remote .....: origin ja correto
    ) else (
        echo.
        echo [AVISO] origin aponta para outro endereco:
        echo         !URL_ATUAL!
        choice /c SN /n /m "Trocar para %REPO_URL%? [S/N] "
        if errorlevel 2 (
            echo   Endereco atual mantido.
        ) else (
            git remote set-url origin "%REPO_URL%"
            echo   origin atualizado.
        )
    )
)

REM ----------------------------------------------------------- 11. push
echo.
echo Enviando para o GitHub...
echo ----------------------------------------------------------
git push -u origin %BRANCH% 2>&1 | more
set "PUSH_ERRO=%errorlevel%"
echo ----------------------------------------------------------

REM o pipe com more invalida o errorlevel; confere pelo status
git status -sb > "%LOG%" 2>&1
findstr /c:"ahead" "%LOG%" >nul 2>&1
if not errorlevel 1 (
    echo.
    echo [ERRO] O push NAO foi concluido.
    echo        Causas mais comuns:
    echo          - login do GitHub cancelado ou token expirado
    echo          - o repositorio remoto nao existe ou esta com outro nome
    echo          - falta permissao de escrita na conta williansdavid
    echo.
    echo        Verifique com:  git status -sb
    echo        E tente de novo: git push -u origin %BRANCH%
    goto :erro
)

REM ----------------------------------------------------------- 12. resumo
echo.
echo ==========================================================
echo   CONCLUIDO
echo ==========================================================
echo   Repositorio : %REPO_URL%
echo   Branch      : %BRANCH%
echo.
for /f "usebackq delims=" %%c in (`git log -1 --oneline`) do echo   Ultimo commit: %%c
echo.
where start >nul 2>&1
if not errorlevel 1 (
    choice /c SN /n /m "Abrir o repositorio no navegador? [S/N] "
    if not errorlevel 2 start "" "https://github.com/williansdavid/controle_de_ponto"
)
echo.
pause
exit /b 0

:erro
echo.
echo ==========================================================
echo   OPERACAO INTERROMPIDA
echo ==========================================================
echo.
pause
exit /b 1