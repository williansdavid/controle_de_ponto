# ============================================================================
# Desinstalador do Sistema de Controle de Ponto — Windows
#
# USO (PowerShell como Administrador):
#   .\desinstalar.ps1
#   .\desinstalar.ps1 -ManterDados       (padrao: mantem)
#   .\desinstalar.ps1 -ApagarDados       (apaga banco, PDFs e log)
#
# ---------------------------------------------------------------------------
# O PADRAO E MANTER OS DADOS.
#
# Desinstalar programa nao e o mesmo que descartar historico de ponto. Quem
# desinstala para reinstalar ou atualizar nao quer perder registro de batida.
# Apagar dados exige a flag explicita -ApagarDados.
# ============================================================================

[CmdletBinding()]
param(
    [string]$Destino = 'C:\Controle_de_Ponto',
    [switch]$ApagarDados
)

$ErrorActionPreference = 'Stop'

$NOME_TAREFA = 'ControlePonto'

function Passo($n, $texto) {
    Write-Host ''
    Write-Host "[$n] $texto" -ForegroundColor Cyan
}

$ehAdmin = ([Security.Principal.WindowsPrincipal] `
    [Security.Principal.WindowsIdentity]::GetCurrent()
    ).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)

if (-not $ehAdmin) {
    Write-Host 'ERRO: rode como Administrador.' -ForegroundColor Red
    Read-Host 'Enter para fechar'
    exit 1
}

Write-Host ''
Write-Host '  Desinstalacao do Controle de Ponto'
Write-Host "  Destino: $Destino"
Write-Host ''

Passo 1 'Parando o servidor'
$tarefa = Get-ScheduledTask -TaskName $NOME_TAREFA -ErrorAction SilentlyContinue
if ($tarefa) {
    Stop-ScheduledTask -TaskName $NOME_TAREFA -ErrorAction SilentlyContinue
    Write-Host '    tarefa parada'
}

Get-Process -Name node -ErrorAction SilentlyContinue |
    Where-Object { $_.Path -and $_.Path.StartsWith($Destino, 'OrdinalIgnoreCase') } |
    ForEach-Object {
        Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue
        Write-Host "    processo node $($_.Id) encerrado"
    }

Passo 2 'Removendo a Tarefa Agendada'
if ($tarefa) {
    Unregister-ScheduledTask -TaskName $NOME_TAREFA -Confirm:$false
    Write-Host "    tarefa '$NOME_TAREFA' removida"
} else {
    Write-Host '    tarefa nao existia'
}

Passo 2.5 'Removendo atalhos do usuario'
# Atalho que sobrevive a desinstalacao vira icone quebrado na area de trabalho:
# o usuario clica e nada acontece. Remove antes dos arquivos.
$areas = @(
    [Environment]::GetFolderPath('Desktop'),
    [Environment]::GetFolderPath('Programs')
)
$removidos = 0
foreach ($area in $areas) {
    if ([string]::IsNullOrWhiteSpace($area)) { continue }
    $lnk = Join-Path $area 'Controle de Ponto.lnk'
    if (Test-Path -LiteralPath $lnk) {
        try { Remove-Item -LiteralPath $lnk -Force; $removidos++ } catch { }
    }
}
$lnkInterno = Join-Path (Join-Path $Destino 'instalador') 'Desinstalar Controle de Ponto.lnk'
if (Test-Path -LiteralPath $lnkInterno) {
    try { Remove-Item -LiteralPath $lnkInterno -Force; $removidos++ } catch { }
}
if ($removidos -gt 0) { Write-Host "    $removidos atalho(s) removido(s)" }
else { Write-Host '    nenhum atalho encontrado' }

Passo 3 'Removendo arquivos'

$PastaDados = Join-Path $Destino 'dados'

if ($ApagarDados) {
    Write-Host '    -ApagarDados informado: banco, PDFs e log serao apagados' -ForegroundColor Yellow
    if (Test-Path $Destino) {
        Remove-Item $Destino -Recurse -Force
        Write-Host '    pasta inteira removida'
    }
} else {
    if (Test-Path $PastaDados) {
        $backup = "$Destino-dados-backup"
        if (Test-Path $backup) { Remove-Item $backup -Recurse -Force -ErrorAction SilentlyContinue }
        Move-Item $PastaDados $backup -Force
        Write-Host "    dados preservados em: $backup" -ForegroundColor Green
    }

    foreach ($sub in @('app', 'runtime', 'instalador')) {
        $alvo = Join-Path $Destino $sub
        if (Test-Path $alvo) {
            Remove-Item $alvo -Recurse -Force
            Write-Host "    removido: $sub"
        }
    }
}

Write-Host ''
Write-Host '  Desinstalacao concluida.' -ForegroundColor Green
if (-not $ApagarDados -and (Test-Path "$Destino-dados-backup")) {
    Write-Host ''
    Write-Host "  Os dados estao em $Destino-dados-backup" -ForegroundColor Yellow
    Write-Host '  Reinstalar com o mesmo -Destino recupera tudo.'
}
Write-Host ''
Read-Host 'Pressione Enter para fechar'