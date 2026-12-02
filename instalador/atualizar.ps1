# ============================================================================
# Atualizacao do Sistema de Controle de Ponto
#
# USO (no servidor do cliente, PowerShell como ADMINISTRADOR)
#   .\atualizar.ps1
#   .\atualizar.ps1 -Origem "D:\pacote-novo\controle-de-ponto-1.0.1"
#   .\atualizar.ps1 -PularBackup      (nao recomendado)
#
# POR QUE ESTE SCRIPT EXISTE
#
# "Basta copiar as pastas menos dados?" Quase - e o "quase" quebra instalacao:
#
#   1. licenca.ini NAO pode ser sobrescrito. Ele mora na RAIZ (nao dentro de
#      dados) e guarda o CNPJ daquele cliente. Copiar o pacote por cima
#      trocaria o CNPJ pelo de outro cliente, ou apagaria o arquivo (porque o
#      pacote nao o contem). O cliente pagante passaria a responder 402.
#
#   2. O servidor precisa estar PARADO. No Windows, copiar por cima de arquivo
#      em uso falha pela metade e deixa a instalacao quebrada: metade da versao
#      velha, metade da nova.
#
#   3. O banco precisa de backup ANTES. A migracao automatica (banco/migracoes
#      .js) roda no boot e altera o banco para o schema novo. Ela e' aditiva e
#      segura, mas atualizacao sem backup e' aposta.
#
#   4. runtime\node nao precisa ser recopiado (sao ~100 MB e nao mudam entre
#      versoes do sistema). Copiar de novo so' gasta tempo.
#
# O QUE O SCRIPT FAZ, EM ORDEM
#   para a Tarefa Agendada -> backup do banco com data -> copia app/docs/
#   instalador (preservando dados e licenca.ini) -> confere licenca.ini ->
#   sobe o servidor -> testa /api/ponto/relogio -> mostra resultado
#
# CODIFICACAO: ASCII puro (PowerShell 5.1 le .ps1 como ANSI).
# ============================================================================

[CmdletBinding()]
param(
    [string]$Origem = '',
    [string]$Destino = 'C:\Controle_de_Ponto',
    [switch]$PularBackup,
    [switch]$SemPerguntas
)

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$PORTA = 3000
$NomeTarefa = 'ControlePonto'

function Ok($texto)    { Write-Host "  ok    $texto" -ForegroundColor Green }
function Nota($texto)  { Write-Host "  ->    $texto" -ForegroundColor DarkGray }
function Alerta($t)    { Write-Host "  !     $t" -ForegroundColor Yellow }
function Falhar($t)    {
    Write-Host ''
    Write-Host "  ERRO: $t" -ForegroundColor Red
    Write-Host ''
    if (-not $SemPerguntas) { Read-Host 'Pressione Enter para fechar' }
    exit 1
}

Write-Host ''
Write-Host 'Atualizacao do Controle de Ponto'
Write-Host '================================'

# --------------------------------------------------------------- 1) origem
Write-Host ''
Write-Host '1) Pasta da versao nova'

if (-not $Origem) {
    # pacote extraido ao lado deste script, ou a pasta atual
    $candidatos = @(
        (Join-Path $PSScriptRoot 'controle-de-ponto'),
        $PSScriptRoot,
        (Join-Path (Split-Path $PSScriptRoot -Parent) 'controle-de-ponto')
    )
    foreach ($c in $candidatos) {
        if (Test-Path -LiteralPath (Join-Path $c 'app\backend\src\servidor.js')) {
            $Origem = $c
            break
        }
    }
}

if (-not $Origem) {
    Falhar 'Nao encontrei a pasta da versao nova. Use -Origem "C:\caminho\controle-de-ponto-1.x.x".'
}

$Origem = (Resolve-Path -LiteralPath $Origem).Path.TrimEnd('\')
$marcador = Join-Path $Origem 'app\backend\src\servidor.js'
if (-not (Test-Path -LiteralPath $marcador)) {
    Falhar "A pasta informada nao parece ser o sistema: falta app\backend\src\servidor.js em $Origem"
}

if (-not (Test-Path -LiteralPath $Destino)) {
    Falhar "A instalacao nao existe em $Destino. Use instalar.ps1 para a primeira instalacao."
}

$Destino = (Resolve-Path -LiteralPath $Destino).Path.TrimEnd('\')

if ($Origem -ieq $Destino) {
    Falhar 'Origem e destino sao a mesma pasta. Extraia o pacote em outro lugar.'
}

Ok "versao nova: $Origem"
Nota "instalacao:  $Destino"

# --------------------------------------------------- 2) servidor parado
Write-Host ''
Write-Host '2) Parando o servidor'

$tarefa = Get-ScheduledTask -TaskName $NomeTarefa -ErrorAction SilentlyContinue
if ($tarefa) {
    try {
        Stop-ScheduledTask -TaskName $NomeTarefa -ErrorAction SilentlyContinue
        Ok 'tarefa agendada parada'
    } catch {
        Alerta 'nao consegui parar a tarefa (segue)'
    }
} else {
    Nota 'tarefa agendada nao encontrada'
}

# Mata o processo node que estiver servindo esta pasta. Sem isso a copia falha
# em arquivo em uso e deixa a instalacao pela metade.
$mortos = 0
$processos = Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" -ErrorAction SilentlyContinue
foreach ($p in $processos) {
    $cmd = $p.CommandLine
    if ($cmd -and $cmd -like "*$Destino*servidor.js*") {
        try {
            Stop-Process -Id $p.ProcessId -Force -ErrorAction Stop
            $mortos++
        } catch { }
    }
}
if ($mortos -gt 0) { Ok "processo do servidor encerrado ($mortos)" } else { Nota 'nenhum processo do servidor em execucao' }

# Espera a porta liberar: copiar com o processo ainda fechando repete o problema.
for ($i = 0; $i -lt 20; $i++) {
    $ocupada = $false
    try {
        $r = Invoke-WebRequest -Uri "http://127.0.0.1:$PORTA/api/ponto/relogio" -TimeoutSec 1 -UseBasicParsing -ErrorAction Stop
        $ocupada = $true
    } catch { $ocupada = $false }

    if (-not $ocupada) { break }
    Start-Sleep -Milliseconds 500
}
Nota "porta $PORTA livre"

# ------------------------------------------------------------ 3) backup
Write-Host ''
Write-Host '3) Backup do banco'

$PastaDados = Join-Path $Destino 'dados'
$Banco = Join-Path $PastaDados 'ponto.db'

$pastaBackup = ''
if (Test-Path -LiteralPath $Banco) {
    if ($PularBackup) {
        Alerta 'backup PULADO (-PularBackup). A migracao vai alterar o banco sem copia.'
    } else {
        $stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
        $pastaBackup = Join-Path $Destino "dados-backup-$stamp"
        New-Item -ItemType Directory -Path $pastaBackup -Force | Out-Null

        # Os tres arquivos: o .db sozinho pode perder a transacao que ainda
        # esta no -wal.
        foreach ($sufixo in @('', '-wal', '-shm')) {
            $de = "$Banco$sufixo"
            if (Test-Path -LiteralPath $de) {
                Copy-Item -LiteralPath $de -Destination (Join-Path $pastaBackup ("ponto.db$sufixo")) -Force
            }
        }
        Ok "backup em $pastaBackup"
    }
} else {
    Nota 'banco ainda nao existe (primeira execucao nao rodou)'
}

# --------------------------------------------------------- 4) licenca.ini
Write-Host ''
Write-Host '4) Preservando a licenca'

$LicencaDestino = Join-Path $Destino 'licenca.ini'
$LicencaOrigem = Join-Path $Origem 'licenca.ini'

if (Test-Path -LiteralPath $LicencaDestino) {
    # Guarda uma copia fora do alcance da copia, para restaurar depois.
    $copiaLicenca = Join-Path $env:TEMP ("licenca-" + [guid]::NewGuid().ToString('N') + '.ini')
    Copy-Item -LiteralPath $LicencaDestino -Destination $copiaLicenca -Force
    Ok 'licenca.ini atual guardada'
} else {
    $copiaLicenca = ''
    if (Test-Path -LiteralPath $LicencaOrigem) {
        Alerta 'esta instalacao NAO tem licenca.ini, mas o pacote tem.'
        Alerta 'Isso e o que aconteceria copiando o pacote errado: o CNPJ de'
        Alerta 'outro cliente entraria aqui. O arquivo do pacote sera IGNORADO.'
    } else {
        Nota 'instalacao sem licenca.ini (sera configurada depois)'
    }
}

# ------------------------------------------------------------- 5) copia
Write-Host ''
Write-Host '5) Copiando a versao nova'

# Copia apenas o que e' codigo. NUNCA: dados, licenca.ini, runtime\node.
foreach ($item in @('app', 'docs', 'instalador')) {
    $de = Join-Path $Origem $item
    if (-not (Test-Path -LiteralPath $de)) { Nota "$item nao existe na versao nova, pulando"; continue }

    $para = Join-Path $Destino $item

    # robocopy espelha: apaga na destino o que nao existe na origem. E' o que
    # remove arquivo obsoleto de versao antiga. /XD protege o que nao pode
    # tocar; /XF protege licenca.ini caso ele esteja dentro de app algum dia.
    # NAO usar $args: e' variavel AUTOMATICA do PowerShell (os argumentos do
    # script). Atribuir nela funciona ate' alguem chamar o script com
    # parametro extra, e entao o robocopy recebe os argumentos errados.
    $opcoes = @(
        $de, $para,
        '/MIR', '/NFL', '/NDL', '/NJH', '/NJS', '/nc', '/ns', '/np',
        '/XD', 'dados', 'node_modules',
        '/XF', 'licenca.ini', '*.db', '*.db-wal', '*.db-shm', '*.log'
    )
    $saida = & robocopy @opcoes
    $codigo = $LASTEXITCODE

    # robocopy: 0-7 e' sucesso (1=copiou, 3=copiou+apagou). 8+ e' erro.
    if ($codigo -ge 8) {
        Write-Host ($saida | Out-String) -ForegroundColor DarkGray
        Falhar "falha ao copiar $item (robocopy codigo $codigo)."
    }
    Ok "$item atualizado"
}

# Restaura a licenca, caso a copia tenha mexido nela de alguma forma.
if ($copiaLicenca -and (Test-Path -LiteralPath $copiaLicenca)) {
    if (-not (Test-Path -LiteralPath $LicencaDestino)) {
        Copy-Item -LiteralPath $copiaLicenca -Destination $LicencaDestino -Force
        Ok 'licenca.ini restaurada'
    } else {
        Nota 'licenca.ini intacta'
    }
    Remove-Item -LiteralPath $copiaLicenca -Force -ErrorAction SilentlyContinue
}

# ------------------------------------------------- 6) conferir licenca
Write-Host ''
Write-Host '6) Conferindo a licenca'

$ExeNode = Join-Path $Destino 'runtime\node\node.exe'
if (-not (Test-Path -LiteralPath $ExeNode)) {
    $ExeNode = 'node'
    if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
        Alerta 'Node nao encontrado (nem portatil nem no PATH). Vou pular a conferencia.'
        $ExeNode = ''
    }
}

if ($ExeNode) {
    Push-Location $Destino
    try {
        $saidaLic = & $ExeNode 'app\scripts\configurar-licenca.js' '--mostrar' 2>&1
        $codigoLic = $LASTEXITCODE
    } finally {
        Pop-Location
    }

    if ($codigoLic -eq 0) {
        $linha = ($saidaLic | Out-String) -split "`r?`n" | Where-Object { $_ -match '^\s*\{' } | Select-Object -Last 1
        try {
            $jl = $linha | ConvertFrom-Json
            if ($jl.cnpj) { Ok ("CNPJ: " + $jl.cnpj) } else { Alerta 'sem CNPJ configurado' }
            if (-not $jl.configura) {
                Alerta 'a licenca nao esta configurada nesta instalacao'
                Nota 'A marcacao de ponto funciona; a administracao responde 402.'
            }
        } catch {
            Alerta 'nao consegui interpretar a saida da licenca'
        }
    } else {
        Alerta "configurar-licenca --mostrar saiu com codigo $codigoLic"
    }
}

# ------------------------------------------------------------ 7) subir
Write-Host ''
Write-Host '7) Subindo o servidor'

if ($tarefa) {
    try {
        Start-ScheduledTask -TaskName $NomeTarefa
        Ok 'tarefa agendada iniciada'
    } catch {
        Alerta "nao consegui iniciar a tarefa: $($_.Exception.Message)"
    }
} else {
    Alerta 'tarefa agendada nao existe; suba o servidor manualmente'
    Nota "instalador\iniciar-servidor.cmd"
}

# ------------------------------------------------------- 8) teste de vida
Write-Host ''
Write-Host '8) Testando o sistema'

$vivo = $false
for ($i = 0; $i -lt 40; $i++) {
    Start-Sleep -Seconds 1
    try {
        $r = Invoke-WebRequest -Uri "http://127.0.0.1:$PORTA/api/ponto/relogio" -TimeoutSec 2 -UseBasicParsing -ErrorAction Stop
        if ($r.StatusCode -eq 200) { $vivo = $true; break }
    } catch {
        # ainda subindo
    }
}

Write-Host ''
if ($vivo) {
    Ok 'sistema respondendo'
    Write-Host ''
    Write-Host "  http://127.0.0.1:$PORTA" -ForegroundColor Cyan
} else {
    Alerta 'o sistema NAO respondeu em 40 segundos'
    Nota "veja o log: $PastaDados\servidor.log"
    Nota "ou rode:    instalador\STATUS.bat"
    if ($pastaBackup) {
        Nota "backup do banco: $pastaBackup"
    }
}

Write-Host ''
if ($pastaBackup) {
    Write-Host "  Backup do banco desta atualizacao:" -ForegroundColor DarkGray
    Write-Host "    $pastaBackup" -ForegroundColor DarkGray
    Write-Host '  Apague quando confirmar que o sistema esta normal.' -ForegroundColor DarkGray
    Write-Host ''
}

if (-not $SemPerguntas) { Read-Host 'Pressione Enter para fechar' }
