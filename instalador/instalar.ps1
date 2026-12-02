# ============================================================================
# Instalador do Sistema de Controle de Ponto - Windows
#
# USO
#   .\instalar.ps1
#   .\instalar.ps1 -Destino "D:\Controle_de_Ponto"
#   .\instalar.ps1 -Origem "C:\outra\pasta\projeto"
#   .\instalar.ps1 -ComDadosDeTeste      (ambiente de desenvolvimento)
#
# ---------------------------------------------------------------------------
# MODO PRODUCAO X MODO DESENVOLVIMENTO
#
#   Producao (padrao): a primeira instalacao roda inicializar-producao.js e
#   cria o schema completo com UM colaborador administrador. Sem marcacoes,
#   sem feriado de teste, sem colaborador ficticio.
#
#   Desenvolvimento (-ComDadosDeTeste): roda re-seed.js, que cria 6
#   colaboradores ficticios, 88 marcacoes, feriado de teste e escalas
#   inventadas - porque as suites de teste precisam de cenario.
#
#   O re-seed e ferramenta de DESENVOLVIMENTO. Instalar producao com ele
#   coloca Ana Paula Ribeiro, Bruno Costa Lima e mais tres na tela de
#   colaboradores do cliente.
#
# ---------------------------------------------------------------------------
# ACAO DA TAREFA AGENDADA
#
#   New-ScheduledTaskAction -Execute recebe o caminho de um EXECUTAVEL.
#   Passar um .cmd direto faz o Agendador aceitar o registro e nao conseguir
#   iniciar, sem escrever log (LastTaskResult 1, servidor.log inexistente).
#
#   Correcao: cmd.exe com /c e o .cmd como argumento, caminho completo do
#   cmd.exe, e CONFERENCIA da acao gravada depois do registro.
#
# ---------------------------------------------------------------------------
# RESOLUCAO DA PASTA DE ORIGEM
#
#   $PSScriptRoot e a pasta "instalador", nao a raiz do projeto. A origem
#   passa a ser DETECTADA por busca de marcador entre tres candidatos: o pai
#   de $PSScriptRoot, o proprio $PSScriptRoot e a pasta atual.
#
# ---------------------------------------------------------------------------
# CODIFICACAO
#
#   Este arquivo e ASCII puro. PowerShell 5.1 le .ps1 como ANSI por padrao e
#   acento em UTF-8 vira lixo na tela.
#
# ---------------------------------------------------------------------------
# REGRA DE DADOS
#
#   dados\ponto.db guardado. Se existir no destino:
#     - a pasta dados NAO e copiada da origem;
#     - a inicializacao NAO roda;
#     - o script avisa e continua.
#
#   Sem isso, rodar o instalador duas vezes apagaria o historico de ponto.
# ============================================================================

[CmdletBinding()]
param(
    [string]$Destino = 'C:\Controle_de_Ponto',
    [string]$Origem = '',
    [string]$NodeVersao = '',
    [switch]$SemAgendamento,
    [switch]$ComDadosDeTeste,
    [string]$AdminUsuario = 'administrador',
    [string]$AdminSenha = 'ponto123',
    [string]$AdminNome = 'Administrador',
    [string]$Cnpj = '',
    [switch]$SemPerguntas
)

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

$PORTA = 3000
$NOME_TAREFA = 'ControlePonto'

$MARCADORES = @(
    'app\backend\src\servidor.js',
    'app\backend\src\config\banco.js',
    'app\scripts\re-seed.js',
    'app\backend\src\banco\migrations\001_schema.sql'
)

# ---------------------------------------------------------------- utilitarios

function Passo($n, $texto) {
    Write-Host ''
    Write-Host "[$n] $texto" -ForegroundColor Cyan
}

function Ok($texto)   { Write-Host "    OK   $texto" -ForegroundColor Green }
function Aviso($t)    { Write-Host "    AVISO $t" -ForegroundColor Yellow }

function Falhar($texto) {
    Write-Host ''
    Write-Host "ERRO: $texto" -ForegroundColor Red
    Write-Host ''
    Read-Host 'Pressione Enter para fechar'
    exit 1
}

# --------------------------------------------------------- 0) resolver origem

$scriptDir = $PSScriptRoot
if (-not $scriptDir -or $scriptDir.Trim() -eq '') {
    $scriptDir = (Get-Location).Path
}

$candidatos = @()
if ($Origem -and $Origem.Trim() -ne '') {
    $candidatos += $Origem.Trim()
} else {
    $candidatos += (Split-Path -Parent $scriptDir)
    $candidatos += $scriptDir
    $candidatos += (Get-Location).Path
}

$OrigemResolvida = $null
$relatorioOrigem = @()

foreach ($c in $candidatos) {
    if (-not $c) { continue }
    if (-not (Test-Path -LiteralPath $c)) {
        $relatorioOrigem += "  $c  ->  NAO EXISTE"
        continue
    }
    $absoluto = (Resolve-Path -LiteralPath $c).Path
    $faltando = @()
    foreach ($m in $MARCADORES) {
        if (-not (Test-Path -LiteralPath (Join-Path $absoluto $m))) { $faltando += $m }
    }
    if ($faltando.Count -eq 0) {
        $OrigemResolvida = $absoluto
        $relatorioOrigem += "  $absoluto  ->  OK"
        break
    } else {
        $relatorioOrigem += "  $absoluto  ->  faltam $($faltando.Count) marcador(es)"
    }
}

if (-not $OrigemResolvida) {
    Write-Host ''
    Write-Host 'ERRO: nao foi possivel localizar a raiz do projeto.' -ForegroundColor Red
    Write-Host ''
    Write-Host '  Candidatos testados:' -ForegroundColor Yellow
    foreach ($linha in $relatorioOrigem) { Write-Host $linha }
    Write-Host ''
    Write-Host '  A raiz do projeto e a pasta que contem "app".' -ForegroundColor Yellow
    Write-Host '  Informe manualmente se estiver em outro lugar:' -ForegroundColor Yellow
    Write-Host '    .\instalar.ps1 -Origem "C:\caminho\do\projeto"' -ForegroundColor Yellow
    Write-Host ''
    Read-Host 'Pressione Enter para fechar'
    exit 1
}

# ------------------------------------------------------------------- banner

Write-Host ''
Write-Host '===============================================================' -ForegroundColor Cyan
Write-Host '  Sistema de Controle de Ponto - Instalador' -ForegroundColor Cyan
Write-Host '===============================================================' -ForegroundColor Cyan
Write-Host ''
Write-Host "  Origem  : $OrigemResolvida"
Write-Host "  Destino : $Destino"
Write-Host "  Porta   : $PORTA"
if ($ComDadosDeTeste) {
    Write-Host '  Modo    : DESENVOLVIMENTO (6 colaboradores ficticios)' -ForegroundColor Yellow
} else {
    Write-Host '  Modo    : PRODUCAO (apenas o administrador)'
}

# ------------------------------------------------------------------ 1) admin

Passo 1 'Verificando privilegio de administrador'

$ehAdmin = ([Security.Principal.WindowsPrincipal] `
    [Security.Principal.WindowsIdentity]::GetCurrent()
    ).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)

if (-not $ehAdmin) {
    Falhar 'Precisa de PowerShell como Administrador. A Tarefa Agendada exige esse privilegio.'
}

Ok 'administrador'

# --------------------------------------------------------------- 2) porta livre

Passo 2 "Verificando se a porta $PORTA esta livre"

$ocupada = $null
try {
    $ocupada = Get-NetTCPConnection -LocalPort $PORTA -State Listen -ErrorAction SilentlyContinue |
        Select-Object -First 1
} catch {
    $linha = netstat -ano | Select-String -Pattern ":$PORTA\s" | Select-Object -First 1
    if ($linha) { $ocupada = $linha }
}

if ($ocupada) {
    $dono = ''
    try {
        $processoId = ($ocupada.OwningProcess)
        $proc = Get-Process -Id $processoId -ErrorAction SilentlyContinue
        if ($proc) { $dono = " (processo: $($proc.ProcessName), PID $processoId)" }
    } catch { }
    Falhar "A porta $PORTA ja esta em uso$dono. Pare a tarefa ou reinicie a maquina."
}

Ok "porta $PORTA livre"

# ----------------------------------------------------------- 3) pasta destino

Passo 3 "Preparando $Destino"

if (-not (Test-Path -LiteralPath $Destino)) {
    New-Item -ItemType Directory -Path $Destino -Force | Out-Null
    Ok 'destino criado'
} else {
    Ok 'destino existente'
}

$DestinoAbsoluto = (Resolve-Path -LiteralPath $Destino).Path.TrimEnd('\')

if ($DestinoAbsoluto -ieq $OrigemResolvida) {
    Falhar "Origem e destino sao a mesma pasta ($DestinoAbsoluto). Escolha um destino diferente."
}

$PastaDados = Join-Path $DestinoAbsoluto 'dados'
$BancoDestino = Join-Path $PastaDados 'ponto.db'

$instalacaoNova = -not (Test-Path -LiteralPath $BancoDestino)

# ---------------------------------------------------------------------------
# RECUPERACAO DO BANCO DE UMA DESINSTALACAO ANTERIOR
#
# O desinstalador (desinstalar.ps1, passo 3) NAO apaga o banco: ele MOVE
# dados\ para <Destino>-dados-backup e apaga app/runtime/instalador. Sem esta
# recuperacao, reinstalar no mesmo destino criava um banco NOVO e os dados do
# cliente ficavam no backup, invisiveis. Medido no teste do dono em 02/12/2026.
#
# A recuperacao e' automatica de proposito: quem desinstalou e reinstalou
# espera encontrar tudo como estava, e o backup tem nome previsivel. O aviso
# e' alto porque reativar banco de outro cliente nao pode ser silencioso.
# ---------------------------------------------------------------------------
$PastaBackup = "$DestinoAbsoluto-dados-backup"

if ($instalacaoNova -and (Test-Path -LiteralPath $PastaBackup)) {
    $bancoNoBackup = Join-Path $PastaBackup 'ponto.db'
    if (Test-Path -LiteralPath $bancoNoBackup) {
        Write-Host ''
        Write-Host '  ATENCAO: encontrei um banco de uma desinstalacao anterior.' -ForegroundColor Yellow
        Write-Host "    Origem: $PastaBackup" -ForegroundColor Yellow
        Write-Host '    Reinstalar no mesmo destino recupera os dados (colaboradores,' -ForegroundColor DarkGray
        Write-Host '    marcacoes, escalas) que estavam nesse banco.' -ForegroundColor DarkGray
        Write-Host ''

        $recuperar = $true
        if (-not $SemPerguntas) {
            $resp = Read-Host '  Recuperar esse banco? [S/n]'
            if ($resp -and $resp.Trim().ToLower().StartsWith('n')) { $recuperar = $false }
        }

        if ($recuperar) {
            Copy-Item -LiteralPath $PastaBackup -Destination $PastaDados -Recurse -Force
            $instalacaoNova = -not (Test-Path -LiteralPath $BancoDestino)
            if (-not $instalacaoNova) {
                Ok 'banco anterior recuperado - inicializacao NAO sera executada'
                Write-Host '    Colaboradores, marcacoes e escalas do backup estao no lugar.' -ForegroundColor DarkGray
            } else {
                Write-Host '    A recuperacao falhou: a inicializacao segue como instalacao nova.' -ForegroundColor Yellow
            }
        } else {
            Ok 'banco anterior ignorado - sera criado um novo'
            Write-Host "    O backup continua em $PastaBackup" -ForegroundColor DarkGray
        }
    }
}

if ($instalacaoNova) {
    Write-Host '    INSTALACAO NOVA: nao existe banco no destino.'
} else {
    Write-Host '    ATUALIZACAO: banco existente sera PRESERVADO.' -ForegroundColor Yellow
    Write-Host "      $BancoDestino"
}

# ------------------------------------------------------------------ 4) copia

Passo 4 'Copiando a aplicacao'

$pastaAppOrigem = Join-Path $OrigemResolvida 'app'
$pastaAppDestino = Join-Path $DestinoAbsoluto 'app'

if (-not (Test-Path -LiteralPath $pastaAppOrigem)) {
    Falhar "Pasta app nao encontrada em $pastaAppOrigem"
}

Write-Host "    robocopy $pastaAppOrigem -> $pastaAppDestino"

$saidaRobo = robocopy $pastaAppOrigem $pastaAppDestino /MIR /NFL /NDL /NJH /NJS /NP /R:2 /W:1
$codigoRobo = $LASTEXITCODE

if ($codigoRobo -ge 8) {
    Write-Host ''
    Write-Host '  Ultimas linhas do robocopy:' -ForegroundColor Yellow
    $saidaRobo | Select-Object -Last 15 | ForEach-Object { Write-Host "    $_" }
    Falhar "robocopy falhou ao copiar a aplicacao (codigo $codigoRobo)."
}

Ok "aplicacao copiada (robocopy codigo $codigoRobo)"

if (-not (Test-Path -LiteralPath $PastaDados)) {
    New-Item -ItemType Directory -Path $PastaDados -Force | Out-Null
    Ok 'pasta dados criada'
} else {
    Ok 'pasta dados preservada'
}

$PastaRelatorios = Join-Path $PastaDados 'relatorios'
if (-not (Test-Path -LiteralPath $PastaRelatorios)) {
    New-Item -ItemType Directory -Path $PastaRelatorios -Force | Out-Null
    Ok 'pasta relatorios criada'
}

# ------------------------------------------------------------------- 5) node

Passo 5 'Obtendo Node portatil'

$PastaRuntime = Join-Path $DestinoAbsoluto 'runtime'
$PastaNode = Join-Path $PastaRuntime 'node'
$ExeNode = Join-Path $PastaNode 'node.exe'

$precisaBaixar = $true

if (Test-Path -LiteralPath $ExeNode) {
    try {
        $versaoAtual = (& $ExeNode --version) 2>$null
        if ($versaoAtual -match '^v(\d+)\.(\d+)\.') {
            $maior = [int]$Matches[1]
            $menor = [int]$Matches[2]
            if ($maior -gt 22 -or ($maior -eq 22 -and $menor -ge 5)) {
                Ok "Node ja presente: $versaoAtual"
                $precisaBaixar = $false
            } else {
                Aviso "Node $versaoAtual e antigo para node:sqlite. Baixando de novo."
            }
        }
    } catch {
        Aviso 'Node presente mas nao executavel. Baixando de novo.'
    }
}

if ($precisaBaixar) {
    $versao = $NodeVersao

    if (-not $versao) {
        Write-Host '    consultando o indice oficial do nodejs.org ...'
        try {
            $indice = Invoke-RestMethod -Uri 'https://nodejs.org/dist/index.json' -TimeoutSec 30
            $lts = $indice | Where-Object { $_.lts -ne $false } | Select-Object -First 1
            if (-not $lts) { throw 'indice sem LTS' }
            $versao = $lts.version
        } catch {
            Aviso 'Nao foi possivel consultar o indice. Usando versao fixa de reserva.'
            $versao = 'v24.11.0'
        }
    }

    if ($versao -notmatch '^v\d+\.\d+\.\d+$') {
        Falhar "Versao de Node invalida: $versao (esperado v24.11.0)"
    }

    $nomeZip = "node-$versao-win-x64.zip"
    $url = "https://nodejs.org/dist/$versao/$nomeZip"
    $zipTemp = Join-Path $env:TEMP $nomeZip

    Write-Host "    baixando $versao ..."
    try {
        Invoke-WebRequest -Uri $url -OutFile $zipTemp -UseBasicParsing -TimeoutSec 300
    } catch {
        Falhar "Falha ao baixar o Node de $url. Sem internet, instale manualmente e rode com -NodeVersao."
    }

    if (-not (Test-Path -LiteralPath $zipTemp)) { Falhar 'Download nao gerou arquivo.' }

    $tamanho = (Get-Item -LiteralPath $zipTemp).Length
    if ($tamanho -lt 5000000) {
        Falhar "Arquivo do Node suspeito ($tamanho bytes). Verifique proxy ou firewall."
    }
    Ok ("download concluido (" + [math]::Round($tamanho / 1MB, 1) + " MB)")

    if (Test-Path -LiteralPath $PastaNode) {
        Remove-Item -LiteralPath $PastaNode -Recurse -Force
    }
    New-Item -ItemType Directory -Path $PastaRuntime -Force | Out-Null

    $extrairTemp = Join-Path $env:TEMP ("node-extrair-" + [guid]::NewGuid().ToString('N'))
    Write-Host '    extraindo ...'
    Expand-Archive -Path $zipTemp -DestinationPath $extrairTemp -Force

    $pastaExtraida = Get-ChildItem -Path $extrairTemp -Directory | Select-Object -First 1
    if (-not $pastaExtraida) { Falhar 'Zip do Node nao contem pasta esperada.' }

    Move-Item -LiteralPath $pastaExtraida.FullName -Destination $PastaNode -Force

    Remove-Item -LiteralPath $extrairTemp -Recurse -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $zipTemp -Force -ErrorAction SilentlyContinue

    if (-not (Test-Path -LiteralPath $ExeNode)) { Falhar 'node.exe nao encontrado apos extrair.' }

    $versaoFinal = (& $ExeNode --version) 2>$null
    if ($versaoFinal -notmatch '^v(\d+)\.(\d+)\.') {
        Falhar "Node extraido nao respondeu com versao. Saida: $versaoFinal"
    }

    $maior = [int]$Matches[1]
    $menor = [int]$Matches[2]

    if ($maior -lt 22 -or ($maior -eq 22 -and $menor -lt 5)) {
        Falhar "Node $versaoFinal nao atende o minimo (22.5) para node:sqlite."
    }

    Ok "Node instalado: $versaoFinal"
}

# ------------------------------------------------------- 6) inicializar banco

Passo 6 'Inicializando o banco'

$PastaApp = Join-Path $DestinoAbsoluto 'app'

if ($instalacaoNova) {
    if ($ComDadosDeTeste) {
        $script = Join-Path $PastaApp 'scripts\re-seed.js'

        if (-not (Test-Path -LiteralPath $script)) {
            Falhar "re-seed.js nao encontrado em $script"
        }

        Write-Host '    MODO DESENVOLVIMENTO: rodando re-seed (6 colaboradores ficticios)' -ForegroundColor Yellow

        Push-Location $PastaApp
        try {
            $saida = & $ExeNode $script 2>&1
            $codigo = $LASTEXITCODE
        } finally {
            Pop-Location
        }

        $textoSaida = ($saida | Out-String)

        if ($codigo -ne 0) {
            Write-Host $textoSaida -ForegroundColor DarkGray
            Falhar "re-seed falhou (codigo $codigo)."
        }
        if ($textoSaida -notmatch 'Seed consistente') {
            Write-Host $textoSaida -ForegroundColor DarkGray
            Falhar 're-seed nao reportou "Seed consistente".'
        }

        Ok 'banco de teste criado (6 colaboradores, 88 marcacoes)'
    } else {
        $script = Join-Path $PastaApp 'scripts\inicializar-producao.js'

        if (-not (Test-Path -LiteralPath $script)) {
            Falhar "inicializar-producao.js nao encontrado em $script. A pasta app copiada esta incompleta."
        }

        Write-Host '    MODO PRODUCAO: criando o schema e o administrador'

        # --com-escala: o administrador tambem bate ponto.
        #
        # Pedido do dono: "esse usuario deveria ser inserido diretamente no
        # banco como adm, assim o sistema usa os recursos como para todos e
        # da pra trocar ou excluir".
        #
        # Sem esta flag o admin nasce sem escala, cai em 'folga' todo dia por
        # sem_escala_para_a_data e nao consegue registrar batida - ele fica
        # pela metade: usa a administracao e nao usa o ponto. Com a flag ele
        # e um colaborador completo, igual aos demais: tem escala, bate
        # ponto, pode ser editado e desativado pela propria tela.
        #
        # A escala criada e seg-sex 08:00-12:00 / 13:00-17:00. Se a jornada
        # dele for outra, a tela de escalas ajusta depois.
        $argumentosNode = @(
            $script,
            '--confirmar',
            '--nome', $AdminNome,
            '--usuario', $AdminUsuario,
            '--senha', $AdminSenha,
            '--com-escala'
        )

        Push-Location $PastaApp
        try {
            $saida = & $ExeNode @argumentosNode 2>&1
            $codigo = $LASTEXITCODE
        } finally {
            Pop-Location
        }

        $textoSaida = ($saida | Out-String)

        if ($codigo -ne 0) {
            Write-Host $textoSaida -ForegroundColor DarkGray
            Falhar "inicializar-producao falhou (codigo $codigo)."
        }
        if ($textoSaida -notmatch 'Producao inicializada') {
            Write-Host $textoSaida -ForegroundColor DarkGray
            Falhar 'inicializar-producao nao reportou "Producao inicializada".'
        }

        Ok "banco de producao criado: 1 administrador ($AdminUsuario)"
    }
} else {
    Ok 'banco existente mantido - inicializacao NAO executada'
}

# ------------------------------------------- 6.5) licenca (CNPJ do cliente)

# POR QUE O CNPJ E' PERGUNTADO AQUI
#
# O CNPJ e' a unica coisa que varia por instalacao: a URL e a chave do
# Supabase sao iguais para todos e vem no pacote. Pedir aqui evita mandar um
# arquivo pronto por cliente e evita o cliente editar arquivo de configuracao
# a mao.
#
# A VALIDACAO DO DIGITO VERIFICADOR E' FEITA PELO NODE, NAO AQUI.
#
# O CNPJ alfanumerico (Receita Federal, desde 31/07/2026) usa regra propria:
# valor do caractere = codigo ASCII - 48, pesos 2 a 9 da direita para a
# esquerda, resto < 2 -> digito 0. Reimplementar essa conta em PowerShell
# criaria uma segunda versao do mesmo calculo - e quando uma divergir, o
# instalador aceita CNPJ que o sistema recusa (ou o contrario), sem ninguem
# perceber. Uma implementacao so': app/backend/src/licenca/cnpj.js, coberta
# por 39 assercoes com os CNPJs de referencia da Receita.

Passo 6.5 'Configurando a licenca (CNPJ do cliente)'

$scriptLicenca = Join-Path $PastaApp 'scripts\configurar-licenca.js'
$cnpjFinal = $Cnpj

if (-not (Test-Path -LiteralPath $scriptLicenca)) {
    Falhar "configurar-licenca.js nao encontrado em $scriptLicenca. A pasta app copiada esta incompleta."
}

# Instalacao que ja tem CNPJ gravado nao pergunta de novo: e' upgrade, nao
# instalacao nova, e regravar perguntando arriscaria trocar o CNPJ por engano.
$jaConfigurada = $false
$saidaMostrar = & $ExeNode $scriptLicenca --mostrar 2>&1
$textoMostrar = ($saidaMostrar | Out-String)
try {
    $jm = $textoMostrar | ConvertFrom-Json
    if ($jm.configurado) {
        $jaConfigurada = $true
        Ok ("licenca ja configurada: " + $jm.cnpj)
    }
} catch {
    # sem licenca.ini legivel: segue como instalacao nova
}

if (-not $jaConfigurada -and -not $cnpjFinal -and -not $SemPerguntas) {
    Write-Host ''
    Write-Host '  Informe o CNPJ do cliente que vai usar este sistema.'
    Write-Host '  Aceita o formato numerico (00.000.000/0000-00) e o alfanumerico'
    Write-Host '  novo, que pode ter letras (12.ABC.345/01DE-35).'
    Write-Host ''
    Write-Host '  Deixe em branco para configurar depois: neste caso a area' -ForegroundColor DarkGray
    Write-Host '  administrativa fica bloqueada ate a liberacao, e a marcacao' -ForegroundColor DarkGray
    Write-Host '  de ponto funciona normalmente.' -ForegroundColor DarkGray
    Write-Host ''

    for ($tentativa = 1; $tentativa -le 3; $tentativa++) {
        $digitado = Read-Host '  CNPJ'

        if ([string]::IsNullOrWhiteSpace($digitado)) { break }

        $saidaVal = & $ExeNode $scriptLicenca --cnpj $digitado 2>&1
        $codigoVal = $LASTEXITCODE
        $textoVal = ($saidaVal | Out-String)

        if ($codigoVal -eq 0) {
            $cnpjFinal = $digitado
            break
        }

        # codigo 2 = CNPJ invalido, com a mensagem explicando o que corrigir.
        # Qualquer outro codigo e' falha de ambiente (Node, permissao): nao
        # adianta digitar de novo, entao para aqui.
        if ($codigoVal -eq 2) {
            $linhaErro = ($textoVal -split "`r?`n" | Where-Object { $_ -match '^\s*\{' } | Select-Object -Last 1)
            try {
                $je = $linhaErro | ConvertFrom-Json
                Write-Host ('    ' + $je.mensagem) -ForegroundColor Yellow
            } catch {
                Write-Host '    CNPJ invalido.' -ForegroundColor Yellow
            }
            if ($tentativa -lt 3) {
                Write-Host '  Tente de novo, ou deixe em branco para configurar depois.' -ForegroundColor DarkGray
            } else {
                Write-Host '  Tres tentativas invalidas.' -ForegroundColor Yellow
                Write-Host '  Vou instalar NAO ATIVADO. Depois, rode:' -ForegroundColor DarkGray
                Write-Host ('    node app\scripts\configurar-licenca.js --cnpj "00.000.000/0000-00"') -ForegroundColor DarkGray
            }
        } else {
            Write-Host $textoVal -ForegroundColor DarkGray
            break
        }
    }
}

if ($cnpjFinal) {
    # --consultar grava e ja' pergunta ao servidor, para o instalador poder
    # dizer na hora se o cliente esta liberado. Sem internet a gravacao
    # continua valida: a conferencia acontece no primeiro boot.
    $saidaLic = & $ExeNode $scriptLicenca --cnpj $cnpjFinal --consultar 2>&1
    $codigoLic = $LASTEXITCODE
    $textoLic = ($saidaLic | Out-String)
    $linhaLic = ($textoLic -split "`r?`n" | Where-Object { $_ -match '^\s*\{' } | Select-Object -Last 1)

    if ($codigoLic -ne 0) {
        Write-Host $textoLic -ForegroundColor DarkGray
        Falhar "nao foi possivel gravar a licenca (codigo $codigoLic)."
    }

    try {
        $jl = $linhaLic | ConvertFrom-Json
        Ok ("CNPJ gravado: " + $jl.cnpj)

        if ($jl.consulta) {
            switch ($jl.consulta.estado) {
                'ok' {
                    Ok 'licenca LIBERADA no servidor'
                }
                'bloqueado' {
                    Write-Host '    ATENCAO: o servidor respondeu BLOQUEADO.' -ForegroundColor Yellow
                    Write-Host ('    ' + $jl.consulta.mensagem) -ForegroundColor Yellow
                    Write-Host '    A marcacao de ponto funciona; a administracao fica bloqueada.' -ForegroundColor DarkGray
                }
                'desconhecido' {
                    Write-Host '    ATENCAO: este CNPJ nao esta cadastrado no servidor.' -ForegroundColor Yellow
                    Write-Host '    Confira o numero. Se estiver certo, cadastre o cliente antes' -ForegroundColor DarkGray
                    Write-Host '    de entregar o sistema: a administracao fica bloqueada.' -ForegroundColor DarkGray
                }
                default {
                    Write-Host '    Nao foi possivel confirmar a licenca agora (sem conexao).' -ForegroundColor Yellow
                    Write-Host '    A gravacao esta feita; a conferencia acontece no proximo boot.' -ForegroundColor DarkGray
                }
            }
        }
    } catch {
        Ok 'licenca gravada (nao consegui interpretar a resposta)'
    }
} elseif (-not $jaConfigurada) {
    Write-Host '    Sem CNPJ: o sistema sera instalado NAO ATIVADO.' -ForegroundColor Yellow
    Write-Host '    A area administrativa responde 402 ate a liberacao.' -ForegroundColor Yellow
    Write-Host '    A marcacao de ponto funciona normalmente.' -ForegroundColor DarkGray
}

# ------------------------------------------------------ 7) launcher (cmd)

Passo 7 'Preparando o lancador do servidor'

$PastaInstalador = Join-Path $DestinoAbsoluto 'instalador'
if (-not (Test-Path -LiteralPath $PastaInstalador)) {
    New-Item -ItemType Directory -Path $PastaInstalador -Force | Out-Null
}

$launcherOrigem = Join-Path $scriptDir 'iniciar-servidor.cmd'
$launcherDestino = Join-Path $PastaInstalador 'iniciar-servidor.cmd'

if (Test-Path -LiteralPath $launcherOrigem) {
    Copy-Item -LiteralPath $launcherOrigem -Destination $launcherDestino -Force
} elseif (Test-Path -LiteralPath $launcherDestino) {
    Ok 'lancador ja presente no destino'
} else {
    Falhar "iniciar-servidor.cmd nao encontrado em $scriptDir nem em $PastaInstalador."
}

if (-not (Test-Path -LiteralPath $launcherDestino)) {
    Falhar "Lancador nao ficou em $launcherDestino"
}

Ok "lancador em $launcherDestino"

# -------------------------------------------------- 7b) atalhos e icone

Passo '7b/10' 'Criando atalhos e icone do aplicativo'

# Os quatro arquivos que fazem o sistema parecer um programa instalado:
#   ABRIR-SISTEMA.bat  -> abre em janela de app (Edge/Chrome --app)
#   DESINSTALAR.bat    -> remove
#   ponto.ico          -> icone dos atalhos e da janela
# Sem eles o usuario tem uma pasta com arquivos, nao um sistema.

$PastaAppUsuario = Join-Path $DestinoAbsoluto 'instalador'

foreach ($nome in @('ABRIR-SISTEMA.bat', 'ponto.ico', 'STATUS.bat', 'DESINSTALAR.bat', 'desinstalar.ps1')) {
    $de = Join-Path $scriptDir $nome
    $para = Join-Path $PastaAppUsuario $nome
    if (Test-Path -LiteralPath $de) {
        Copy-Item -LiteralPath $de -Destination $para -Force
    } elseif (-not (Test-Path -LiteralPath $para)) {
        Aviso "arquivo $nome nao encontrado (atalho pode ficar sem ele)"
    }
}

$exeAbrir = Join-Path $PastaAppUsuario 'ABRIR-SISTEMA.bat'
$icone = Join-Path $PastaAppUsuario 'ponto.ico'

if (Test-Path -LiteralPath $exeAbrir) {

    # WScript.Shell cria o .lnk. E a via nativa do Windows: nao exige modulo
    # extra e funciona em qualquer Windows 10/11.
    $ws = New-Object -ComObject WScript.Shell

    $areas = @(
        [Environment]::GetFolderPath('Desktop'),
        [Environment]::GetFolderPath('Programs')
    )

    $criados = 0
    foreach ($area in $areas) {
        if ([string]::IsNullOrWhiteSpace($area)) { continue }
        if (-not (Test-Path -LiteralPath $area)) { continue }

        $lnk = Join-Path $area 'Controle de Ponto.lnk'
        try {
            $atalho = $ws.CreateShortcut($lnk)
            $atalho.TargetPath = $exeAbrir
            $atalho.WorkingDirectory = $PastaAppUsuario
            $atalho.Description = 'Controle de Ponto - abrir o sistema'
            if (Test-Path -LiteralPath $icone) {
                $atalho.IconLocation = $icone
            }
            $atalho.WindowStyle = 7   # minimizado: o .bat nao pisca na tela
            $atalho.Save()
            $criados++
        } catch {
            Aviso "nao foi possivel criar atalho em $area : $($_.Exception.Message)"
        }
    }

    if ($criados -gt 0) { Ok "$criados atalho(s) criado(s) com icone" }
    else { Aviso 'nenhum atalho criado' }

    # Atalho do DESINSTALAR junto ao app, para nao depender de lembrar o caminho
    $exeDes = Join-Path $PastaAppUsuario 'DESINSTALAR.bat'
    if (Test-Path -LiteralPath $exeDes) {
        try {
            $lnkDes = Join-Path $PastaAppUsuario 'Desinstalar Controle de Ponto.lnk'
            $a2 = $ws.CreateShortcut($lnkDes)
            $a2.TargetPath = $exeDes
            $a2.WorkingDirectory = $PastaAppUsuario
            if (Test-Path -LiteralPath $icone) { $a2.IconLocation = $icone }
            $a2.Save()
        } catch { }
    }
} else {
    Aviso 'ABRIR-SISTEMA.bat ausente: atalhos nao criados'
}

# --------------------------------------------------------- 8) tarefa agendada

Passo 8 'Registrando a Tarefa Agendada no boot'

if ($SemAgendamento) {
    Aviso 'flag -SemAgendamento: tarefa nao registrada'
} else {
    $existente = Get-ScheduledTask -TaskName $NOME_TAREFA -ErrorAction SilentlyContinue
    if ($existente) {
        Write-Host '    tarefa anterior encontrada, sera substituida'
        Unregister-ScheduledTask -TaskName $NOME_TAREFA -Confirm:$false -ErrorAction SilentlyContinue
    }

    $exeCmd = Join-Path $env:SystemRoot 'System32\cmd.exe'

    if (-not (Test-Path -LiteralPath $exeCmd)) {
        Falhar "cmd.exe nao encontrado em $exeCmd. SystemRoot invalido?"
    }

    $argumentos = '/c "' + $launcherDestino + '"'

    $acao = New-ScheduledTaskAction `
        -Execute $exeCmd `
        -Argument $argumentos `
        -WorkingDirectory $PastaInstalador

    $gatilho = New-ScheduledTaskTrigger -AtStartup

    $config = New-ScheduledTaskSettingsSet `
        -AllowStartIfOnBatteries `
        -DontStopIfGoingOnBatteries `
        -StartWhenAvailable `
        -RestartCount 3 `
        -RestartInterval (New-TimeSpan -Minutes 1) `
        -ExecutionTimeLimit (New-TimeSpan -Seconds 0) `
        -MultipleInstances IgnoreNew

    $principalUsado = ''

    try {
        $principal = New-ScheduledTaskPrincipal `
            -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest

        Register-ScheduledTask `
            -TaskName $NOME_TAREFA `
            -Action $acao `
            -Trigger $gatilho `
            -Settings $config `
            -Principal $principal `
            -Description 'Sistema de Controle de Ponto - servidor HTTP na porta 3000' `
            -Force | Out-Null

        $principalUsado = 'SYSTEM'
        Ok 'registrada como SYSTEM'
    } catch {
        Aviso "SYSTEM recusado: $($_.Exception.Message)"
        Write-Host '    tentando com o usuario atual (S4U, sem senha)...'

        try {
            $principal = New-ScheduledTaskPrincipal `
                -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType S4U -RunLevel Highest

            Register-ScheduledTask `
                -TaskName $NOME_TAREFA `
                -Action $acao `
                -Trigger $gatilho `
                -Settings $config `
                -Principal $principal `
                -Description 'Sistema de Controle de Ponto - servidor HTTP na porta 3000' `
                -Force | Out-Null

            $principalUsado = 'S4U'
            Ok 'registrada como S4U'
        } catch {
            Falhar "Nao foi possivel registrar a tarefa. Erro: $($_.Exception.Message)"
        }
    }

    $conferida = (Get-ScheduledTask -TaskName $NOME_TAREFA).Actions[0]

    Write-Host ''
    Write-Host '    Acao gravada na tarefa:'
    Write-Host "      Execute   : $($conferida.Execute)"
    Write-Host "      Arguments : $($conferida.Arguments)"
    Write-Host "      WorkDir   : $($conferida.WorkingDirectory)"
    Write-Host "      Principal : $principalUsado"

    $execOk = $conferida.Execute -like '*cmd.exe'
    $argOk  = $conferida.Arguments -like "*$launcherDestino*"

    if (-not $execOk -or -not $argOk) {
        Write-Host ''
        Write-Host 'ERRO: a acao gravada nao e a esperada.' -ForegroundColor Red
        Write-Host "  Esperado Execute com cmd.exe  : $execOk" -ForegroundColor Red
        Write-Host "  Esperado Arguments com o .cmd : $argOk" -ForegroundColor Red
        Write-Host ''
        Write-Host '  A tarefa NAO vai funcionar assim.' -ForegroundColor Yellow
        Write-Host ''
        Read-Host 'Pressione Enter para fechar'
        exit 1
    }

    Ok 'acao conferida: cmd.exe /c com o lancador nos argumentos'
}

# --------------------------------------------------------------- 9) iniciar

Passo 9 'Iniciando o servidor agora'

$respondeu = $false

if (-not $SemAgendamento) {
    try {
        Start-ScheduledTask -TaskName $NOME_TAREFA
        Ok 'tarefa iniciada'
    } catch {
        Aviso "Nao foi possivel iniciar a tarefa: $($_.Exception.Message)"
    }
}

Write-Host '    aguardando o servidor responder (ate 40s) ...'

for ($i = 1; $i -le 40; $i++) {
    Start-Sleep -Seconds 1
    try {
        $r = Invoke-WebRequest -Uri "http://127.0.0.1:$PORTA/api/ponto/relogio" `
            -UseBasicParsing -TimeoutSec 3
        if ($r.StatusCode -eq 200) { $respondeu = $true; break }
    } catch { }
    if ($i % 10 -eq 0) { Write-Host "    ... $i s" }
}

$log = Join-Path $PastaDados 'servidor.log'

Write-Host ''

if ($respondeu) {
    Ok 'servidor respondeu 200 em /api/ponto/relogio'
} else {
    Aviso 'Servidor nao respondeu em 40s.'
    if (Test-Path -LiteralPath $log) {
        Write-Host '    Log existe. Ultimas 25 linhas:' -ForegroundColor Yellow
        Write-Host '    -------------------------------------------------------------'
        Get-Content -LiteralPath $log -Tail 25 | ForEach-Object { Write-Host "    $_" }
        Write-Host '    -------------------------------------------------------------'
    } else {
        Write-Host '    O LOG NAO FOI CRIADO. O lancador nao executou.' -ForegroundColor Yellow
        Write-Host '    Rode: Get-ScheduledTaskInfo -TaskName ControlePonto' -ForegroundColor Yellow
    }
}

# ------------------------------------------------------------- 10) resumo

Write-Host ''
Write-Host '===============================================================' -ForegroundColor Green
Write-Host '  Instalacao concluida' -ForegroundColor Green
Write-Host '===============================================================' -ForegroundColor Green
Write-Host ''
Write-Host "  Sistema     : http://127.0.0.1:$PORTA"
Write-Host "  Aplicacao   : $PastaApp"
Write-Host "  Dados       : $PastaDados"
Write-Host "  Node        : $ExeNode"
Write-Host "  Log         : $log"
if (-not $SemAgendamento) {
    Write-Host "  Tarefa      : $NOME_TAREFA (sobe automaticamente no boot)"
}

if ($instalacaoNova -and -not $ComDadosDeTeste) {
    Write-Host ''
    Write-Host '  ACESSO' -ForegroundColor Yellow
    Write-Host "    Usuario : $AdminUsuario"
    Write-Host "    Senha   : $AdminSenha"
    Write-Host ''
    Write-Host '    O banco tem APENAS este administrador.' -ForegroundColor Yellow
    Write-Host '    Cadastre os colaboradores reais na tela de colaboradores,' -ForegroundColor Yellow
    Write-Host '    cada um com a sua escala.' -ForegroundColor Yellow
    Write-Host '    Troque a senha do administrador no primeiro acesso.' -ForegroundColor Yellow
}

if ($instalacaoNova -and $ComDadosDeTeste) {
    Write-Host ''
    Write-Host '  AMBIENTE DE DESENVOLVIMENTO' -ForegroundColor Yellow
    Write-Host '    6 colaboradores ficticios, 88 marcacoes de teste.'
    Write-Host '    NAO use este banco em producao.'
}

Write-Host ''
Write-Host '  Para abrir no navegador:'
Write-Host "    Start-Process 'http://127.0.0.1:$PORTA'"
Write-Host ''
Read-Host 'Pressione Enter para fechar'