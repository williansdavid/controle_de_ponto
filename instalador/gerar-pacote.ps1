# ============================================================================
#  gerar-pacote.ps1 - monta o ZIP de instalacao
# ----------------------------------------------------------------------------
#  Chamado por GERAR-PACOTE.bat (na raiz do projeto).
#
#  Por que PowerShell e nao o build-pacote.js:
#    build-pacote.js exige Node instalado, e a maquina de quem empacota pode
#    nao ter. PowerShell existe em todo Windows 10/11. O .js continua no repo
#    como a versao que roda em Linux (e a que eu uso no sandbox para testar).
#
#  ATENCAO - LISTA DE EXCLUSAO EM DOIS LUGARES
#    Esta lista e a de instalador/pacote/build-pacote.js precisam andar
#    juntas. Sao duas implementacoes do mesmo pacote, uma por sistema
#    operacional. Se mudar aqui, mudar la tambem.
# ============================================================================

$ErrorActionPreference = 'Stop'

$Raiz = Split-Path -Parent $PSScriptRoot
$Versao = if ($env:PONTO_VERSAO) { $env:PONTO_VERSAO } else { '1.0.0' }
$Nome = "controle-de-ponto-$Versao"
$Staging = Join-Path $env:TEMP $Nome
$ZipFinal = Join-Path $Raiz "$Nome.zip"

Write-Host ''
Write-Host '  Gerando pacote de instalacao' -ForegroundColor Cyan
Write-Host "  Versao : $Versao"
Write-Host "  Destino: $ZipFinal"
Write-Host ''

# ---------------------------------------------------------------- limpeza
if (Test-Path -LiteralPath $Staging) {
    Remove-Item -LiteralPath $Staging -Recurse -Force
}
if (Test-Path -LiteralPath $ZipFinal) {
    Remove-Item -LiteralPath $ZipFinal -Force
}
New-Item -ItemType Directory -Path $Staging -Force | Out-Null

# ---------------------------------------------------------------- o que NAO vai
# Pastas inteiras descartadas (caminho relativo a raiz).
$ExcluirPastas = @(
    'dados',              # banco de desenvolvimento: 6 ficticios, 484 marcacoes
    'node_modules',
    '.git',
    'work',
    'tmp',
    'docs\historico',     # 22 .docx de roadmaps antigos
    # instalador\pacote INTEIRO, nao so' o dist: a pasta tem o proprio
    # empacotador (build-pacote.js, regras-pacote.js). Excluindo so' o dist,
    # o build copiava a si mesmo e a conferencia reprovava o pacote por isso.
    # Falha real do dono em 02/12/2026 no Windows. O .js ja' excluia certo;
    # a divergencia entre as DUAS listas e' o defeito de fundo.
    'instalador\pacote',
    'instalador\dist',
    'ferramentas'         # laboratorio: supabase falso, SQL de teste, bateria
)

# Arquivos descartados por nome, em qualquer pasta.
$ExcluirArquivos = @(
    'VARREDURA.md',
    'SUBIR-GIT.bat',
    # CRITICO: guarda o CNPJ de UMA instalacao. Dentro do pacote ele viajaria
    # para TODOS os clientes, e o sistema sairia ativado no CNPJ errado -
    # bloqueando a administracao de quem pagou e liberando a de quem nao
    # pagou. Nasce no destino, pelo passo 6.5 do instalar.ps1. O .gitignore
    # nao protege isto: o build copia do disco, nao do git.
    'licenca.ini',
    # ferramenta do fornecedor: no destino referencia instalador\pacote, que
    # nao existe no pacote
    'gerar-pacote.ps1',
    # o .gitignore nao serve ao cliente e revela a estrutura do repositorio.
    # O .js ja' excluia; o .ps1 nao - divergencia achada pelo
    # testar-listas-pacote.js.
    '.gitignore'
)

# Em app\scripts: suites e diagnosticos nao vao para producao.
$ExcluirScriptPrefixo = @('testar-', 'diag-', 'medir-', 'verificar-', 'capturar-', 'varrer-', 'patch-fetch')

function Testar-Excluido($relativo) {
    $r = $relativo -replace '/', '\'

    foreach ($p in $ExcluirPastas) {
        if ($r -eq $p -or $r.StartsWith($p + '\')) { return $true }
    }

    $nomeArq = Split-Path -Leaf $r
    if ($ExcluirArquivos -contains $nomeArq) { return $true }

    # banco e diarios do SQLite nunca viajam
    if ($nomeArq -match '\.(db|db-wal|db-shm|db-journal|log)$') { return $true }

    # zip grande de execucao anterior (evita o pacote copiar a si mesmo)
    if ($nomeArq -match '\.zip$') { return $true }

    if ($r -like 'app\scripts\*') {
        foreach ($pref in $ExcluirScriptPrefixo) {
            if ($nomeArq.StartsWith($pref)) { return $true }
        }
    }
    return $false
}

# ---------------------------------------------------------------- copia
$copiados = 0
$bytes = 0

function Copiar-Seletivo($origem, $destino, $relativo) {
    foreach ($item in Get-ChildItem -LiteralPath $origem -Force) {
        $rel = if ($relativo) { "$relativo\$($item.Name)" } else { $item.Name }

        if (Testar-Excluido $rel) { continue }

        $alvo = Join-Path $destino $item.Name
        if ($item.PSIsContainer) {
            New-Item -ItemType Directory -Path $alvo -Force | Out-Null
            Copiar-Seletivo $item.FullName $alvo $rel
        } else {
            Copy-Item -LiteralPath $item.FullName -Destination $alvo -Force
            $script:copiados++
            $script:bytes += $item.Length
        }
    }
}

foreach ($topo in @('app', 'instalador', 'docs', 'proposta', 'README.md')) {
    $de = Join-Path $Raiz $topo
    if (-not (Test-Path -LiteralPath $de)) { continue }
    $item = Get-Item -LiteralPath $de
    if ($item.PSIsContainer) {
        New-Item -ItemType Directory -Path (Join-Path $Staging $topo) -Force | Out-Null
        Copiar-Seletivo $de (Join-Path $Staging $topo) $topo
    } else {
        if (Testar-Excluido $topo) { continue }
        Copy-Item -LiteralPath $de -Destination (Join-Path $Staging $topo) -Force
    }
}

# pasta de dados vazia + aviso
$PastaDados = Join-Path $Staging 'dados'
New-Item -ItemType Directory -Path $PastaDados -Force | Out-Null
@'
Esta pasta guarda o banco de producao (ponto.db), criado na instalacao.
Faca backup copiando o arquivo ponto.db com o servidor parado.
'@ | Set-Content -LiteralPath (Join-Path $PastaDados 'LEIA-ME.txt') -Encoding UTF8

# ---------------------------------------------------------------- LEIA-ME
$leiaMe = @"
SISTEMA DE CONTROLE DE PONTO - INSTALACAO
============================================================

PRE-REQUISITO: Windows 10/11 64 bits e PowerShell.
Node NAO precisa estar instalado: o instalador baixa a versao portatil
e coloca em runtime\node. E preciso internet na primeira instalacao.

COMO INSTALAR
  1. Descompacte esta pasta em C:\Controle_de_Ponto
  2. Abra o PowerShell COMO ADMINISTRADOR
  3. cd C:\Controle_de_Ponto\instalador
  4. Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force
  5. .\instalar.ps1

  Ou, mais simples: duplo clique em INSTALAR.bat (ele pede elevacao sozinho).

DEPOIS DE INSTALAR - PRIMEIRO ACESSO
  O instalador cria o administrador e MOSTRA usuario e senha na tela final:
     Usuario : administrador
     Senha   : ponto123
  Se quiser outro usuario ou senha, passe os parametros:
     .\instalar.ps1 -AdminUsuario chefe -AdminSenha "OutraSenha1"

USAR NO DIA A DIA
  Atalho "Controle de Ponto" na Area de Trabalho ou no Menu Iniciar.
  Ele abre em janela de aplicativo (sem abas de navegador).
  O servidor sobe sozinho no boot do Windows.

ATENCAO: nao use re-seed em producao.
  O re-seed cria 6 colaboradores ficticios e centenas de marcacoes de
  teste. Existe para desenvolvimento. Producao usa inicializar-producao.js,
  que o instalador ja roda.

BACKUP
  O banco inteiro e o arquivo dados\ponto.db.
  Pare o servidor (STATUS.bat) e copie esse arquivo.

MANUAL
  Dentro do sistema: botao "Manual" no topo de toda tela administrativa.

DIAGNOSTICO
  Log do servidor: dados\servidor.log
  Status:          instalador\STATUS.bat
  Desinstalar:     instalador\DESINSTALAR.bat
"@
Set-Content -LiteralPath (Join-Path $Staging 'LEIA-ME-INSTALACAO.txt') -Value $leiaMe -Encoding UTF8

# ---------------------------------------------------------------- compacta
Write-Host "  Compactando $copiados arquivos ($([math]::Round($bytes/1MB,1)) MB)..." -ForegroundColor Cyan

# --------------------------------------------------- conferencia do conteudo
# Lista de exclusao erra em silencio: o pacote sai, instala, e o problema so'
# aparece no cliente. Esta checagem erra alto, antes de compactar.
# Mesma regra do instalador/pacote/build-pacote.js (Linux); se mudar num,
# mude no outro.
$Proibidos = @(
    @{ Padrao = '(^|[\\/])licenca\.ini$';              Motivo = 'CNPJ de uma instalacao vazaria para todos' },
    @{ Padrao = '(^|[\\/])dados[\\/].*\.(db|db-wal|db-shm|db-journal)$'; Motivo = 'banco de desenvolvimento junto' },
    @{ Padrao = '^app[\\/]scripts[\\/](testar-|diag-|medir-|verificar-|capturar-|patch-fetch)'; Motivo = 'suite de teste no pacote' },
    @{ Padrao = '^ferramentas[\\/]';                    Motivo = 'laboratorio no pacote' },
    @{ Padrao = '^instalador[\\/](pacote|dist)[\\/]';  Motivo = 'o build copiando a si mesmo' },
    @{ Padrao = '\.zip$';                                Motivo = 'zip de execucao anterior' }
)

$Obrigatorios = @(
    'instalador\instalar.ps1',
    'instalador\iniciar-servidor.cmd',
    'instalador\atualizar.ps1',
    'instalador\ATUALIZAR.bat',
    'app\backend\src\licenca\cnpj.js',
    'app\backend\src\licenca\configuracao.js',
    'app\backend\src\licenca\cliente-supabase.js',
    'app\backend\src\licenca\middleware.js',
    'app\scripts\configurar-licenca.js',
    'app\backend\src\banco\migrations\001_schema.sql'
)

$Problemas = New-Object System.Collections.ArrayList

Get-ChildItem -LiteralPath $Staging -Recurse -File | ForEach-Object {
    $rel = $_.FullName.Substring($Staging.Length + 1) -replace '\\', '/'
    foreach ($p in $Proibidos) {
        if ($rel -match $p.Padrao) {
            [void]$Problemas.Add("$rel - $($p.Motivo)")
        }
    }
}

foreach ($o in $Obrigatorios) {
    $cam = Join-Path $Staging $o
    if (-not (Test-Path -LiteralPath $cam)) {
        [void]$Problemas.Add("FALTANDO: $o")
    }
}

if ($Problemas.Count -gt 0) {
    Write-Host ''
    Write-Host '  PACOTE REPROVADO. Nada foi gerado.' -ForegroundColor Red
    foreach ($pr in $Problemas) { Write-Host "    ! $pr" -ForegroundColor Red }
    Write-Host ''
    Remove-Item -LiteralPath $Staging -Recurse -Force
    Read-Host 'Pressione Enter para fechar'
    exit 1
}

Compress-Archive -Path (Join-Path $Staging '*') -DestinationPath $ZipFinal -CompressionLevel Optimal -Force

$tamZip = (Get-Item -LiteralPath $ZipFinal).Length

Remove-Item -LiteralPath $Staging -Recurse -Force

Write-Host ''
Write-Host '  Pronto.' -ForegroundColor Green
Write-Host "  $ZipFinal"
Write-Host ("  {0:N2} MB compactado de {1:N1} MB" -f ($tamZip/1MB), ($bytes/1MB))
Write-Host ''
Write-Host '  Confira antes de distribuir: o ZIP nao pode conter a pasta dados' -ForegroundColor Yellow
Write-Host '  com banco, nem os scripts testar-*. Se contiver, algo na lista de' -ForegroundColor Yellow
Write-Host '  exclusao mudou.' -ForegroundColor Yellow
Write-Host ''
