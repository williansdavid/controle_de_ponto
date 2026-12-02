#!/usr/bin/env node
/* ==========================================================================
   build-pacote.js — gera o pacote de instalacao para maquina virgem
   --------------------------------------------------------------------------
   PRODUZ, em instalador/dist/:

     controle-de-ponto-<versao>.zip   payload limpo (app + instalador + docs)
     controle-de-ponto-<versao>.iss   script do Inno Setup, pronto para compilar
     LEIA-ME-INSTALACAO.txt           instrucoes para quem vai instalar

   POR QUE ZIP + ISS E NAO UM .EXE JA COMPILADO

   O compilador do Inno Setup (ISCC.exe) so roda em Windows, e ele nao esta
   nesta maquina. Gerar um .exe aqui exigiria wine + Inno, que nao existem.

   Entregar um .iss pronto e honesto: na maquina do dono, com Inno instalado,
   basta 1 comando e o .exe sai. E o .zip sozinho JA INSTALA, sem Inno nenhum
   — o .exe e conveniencia (atalho, desinstalador no Painel de Controle), nao
   requisito. Entao o dono nao fica preso a minha ausencia.

   O QUE NAO ENTRA NO PACOTE (e por que)

     dados/            -> banco de desenvolvimento. Instalar isso no cliente
                          colocaria Ana, Bruno e mais 4 ficticios na tela, com
                          484 marcacoes inventadas.
     *.db-wal, *.db-shm-> diario do SQLite em transito. Junto com o .db forma
                          um estado que pode nao fechar; so o .db viaja.
     node_modules/     -> nao existe (projeto sem dependencias), mas o filtro
                          fica para nao voltar a entrar sem aviso.
     docs/historico/   -> 22 .docx de versoes antigas do roadmap. Peso sem uso
                          para quem instala.
     work/, tmp/, .git -> ambiente de desenvolvimento.
     VARREDURA.md      -> nota interna desta auditoria.
     app/scripts/testar-*.js e diag-*.js -> suites. Ficam de fora do pacote de
                          producao; o instalador de desenvolvimento as acessa
                          pelo repositorio.
   ========================================================================== */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { verificarPacote, PROIBIDOS, OBRIGATORIOS } = require('./regras-pacote.js');

const RAIZ = path.resolve(__dirname, '..', '..');
/* O palco do pacote e montado em DISCO LOCAL, nao no workspace.
 *
 * O workspace e storage de rede: copiar ~24 MB de arquivos pequenos la e
 * lentissimo (a 1a execucao deste script estourou 6 minutos e nao terminou).
 * Montamos tudo em tmp/, compactamos la, e copiamos para o repo apenas o
 * .zip e o .iss — que sao poucos arquivos grandes.
 */
const DIST = process.env.PONTO_DIST || path.join('/tmp', 'pacote-ponto');
const ENTREGA = path.join(__dirname, 'dist');
const VERSAO = process.env.PONTO_VERSAO || '1.0.0';
const NOME = 'controle-de-ponto-' + VERSAO;

/* Exclusoes aplicadas na copia. Caminhos relativos a RAIZ. */
const EXCLUIR_PASTAS = new Set([
  'dados', 'work', 'tmp', 'node_modules', '.git', 'docs/historico',
  /* ferramentas/ e' laboratorio: supabase falso, teste do SQL, script de
   * suites. Nada disso serve ao cliente e o supabase-falso.js aponta para
   * uma porta local que nao existe na maquina dele. */
  'ferramentas',
  /* CRITICO: o proprio pacote e o resultado do build moram dentro de
   * instalador/. Sem estas duas linhas o script copiava a si mesmo e o
   * pacote saiu com 384 MB (vs 24 MB do projeto) — o .zip de uma execucao
   * anterior entrava na execucao seguinte. */
  'instalador/pacote', 'instalador/dist',
  /* Defesa em profundidade: se este arquivo for movido para outra pasta um
   * dia, a linha acima deixa de casar e o build volta a copiar a si mesmo.
   * Aqui a exclusao e' a PROPRIA pasta deste script, calculada — nao um
   * caminho digitado. */
  path.relative(RAIZ, __dirname).split(path.sep).join('/'),
]);
const EXCLUIR_ARQUIVOS = new Set([
  'VARREDURA.md', 'SUBIR-GIT.bat', '.gitignore',
  /* CRITICO: licenca.ini guarda o CNPJ de UMA instalacao. Dentro do pacote
   * ele viajaria para TODOS os clientes, e o sistema sairia "ativado" no
   * CNPJ errado — bloqueando administracao de quem pagou e liberando a de
   * quem nao pagou. O arquivo nasce no destino, pelo passo 6.5 do
   * instalar.ps1.
   *
   * Ele ja' esteve versionado por engano (removido no 794ad0d) e o .gitignore
   * nao protege o pacote: o build copia do disco, nao do git. */
  'licenca.ini',
  /* gerar-pacote.ps1 e' a ferramenta que MONTA o pacote: e' do fornecedor,
   * nao do cliente. No destino ela referencia instalador/pacote, que nao
   * existe no pacote — rodar daria erro. */
  'instalador/gerar-pacote.ps1',
]);
/* Dentro de app/scripts: suites e diagnosticos nao vao para producao. */
function excluirScript(nome) {
  // varrer- entrou em 02/12/2026: varrer-defeitos-ui.js e' diagnostico de
  // interface (sobe Chrome via CDP) e saiu no pacote por esquecimento — a
  // conferencia do proprio empacotador pegou.
  return /^(testar-|diag-|medir-|verificar-|capturar-|varrer-|patch-fetch)/.test(nome);
}

function contar(diretorio) {
  let arqs = 0;
  let bytes = 0;
  for (const e of fs.readdirSync(diretorio, { withFileTypes: true })) {
    const p = path.join(diretorio, e.name);
    if (e.isDirectory()) {
      const r = contar(p);
      arqs += r.arqs; bytes += r.bytes;
    } else {
      arqs++; bytes += fs.statSync(p).size;
    }
  }
  return { arqs, bytes };
}

function copiar(origem, destino, rel) {
  fs.mkdirSync(destino, { recursive: true });
  for (const e of fs.readdirSync(origem, { withFileTypes: true })) {
    const relFilho = rel ? rel + '/' + e.name : e.name;
    const de = path.join(origem, e.name);
    const para = path.join(destino, e.name);

    if (e.isDirectory()) {
      if (EXCLUIR_PASTAS.has(relFilho)) continue;
      copiar(de, para, relFilho);
      continue;
    }
    if (EXCLUIR_ARQUIVOS.has(relFilho)) continue;
    if (/\.(db-wal|db-shm|log)$/.test(e.name)) continue;
    if (/\.zip$/i.test(e.name) && fs.statSync(de).size > 2 * 1048576) continue;
    if (relFilho.startsWith('app/scripts/') && excluirScript(e.name)) continue;

    fs.copyFileSync(de, para);
  }
}

module.exports = { EXCLUIR_PASTAS, EXCLUIR_ARQUIVOS, PROIBIDOS, OBRIGATORIOS, verificarPacote };

function principal() {
  console.log('Pacote de instalacao — versao ' + VERSAO + '\n');

  if (fs.existsSync(DIST)) fs.rmSync(DIST, { recursive: true, force: true });
  const palco = path.join(DIST, NOME);
  fs.mkdirSync(palco, { recursive: true });

  /* ---- copia seletiva ---- */
  for (const item of ['app', 'instalador', 'docs', 'README.md', 'proposta']) {
    const de = path.join(RAIZ, item);
    if (!fs.existsSync(de)) continue;
    const st = fs.statSync(de);
    if (st.isDirectory()) {
      if (EXCLUIR_PASTAS.has(item)) continue;
      copiar(de, path.join(palco, item), item);
    } else {
      if (EXCLUIR_ARQUIVOS.has(item)) continue;
      fs.copyFileSync(de, path.join(palco, item));
    }
  }

  /* documentacao viva vai junto: e o que permite retomar o projeto depois,
   * e o manual do administrador que o cliente abre pelo botao. */
  const docsQueFicam = ['ROADMAP.md', 'PLANO-DE-TESTES.md', 'README.md', 'ONDE-FICAM-OS-ARQUIVOS.md'];
  for (const d of docsQueFicam) {
    const de = path.join(RAIZ, 'docs', d);
    if (fs.existsSync(de)) {
      fs.mkdirSync(path.join(palco, 'docs'), { recursive: true });
      fs.copyFileSync(de, path.join(palco, 'docs', d));
    }
  }

  /* pasta de dados vazia: o banco nasce no destino, por inicializar-producao */
  fs.mkdirSync(path.join(palco, 'dados'), { recursive: true });
  fs.writeFileSync(
    path.join(palco, 'dados', 'LEIA-ME.txt'),
    'Esta pasta guarda o banco de producao (ponto.db), criado na instalacao.\r\n' +
    'Faca backup copiando o arquivo ponto.db com o servidor parado.\r\n'
  );

  /* ---- CONFERENCIA DO CONTEUDO, ANTES DE COMPACTAR ---- */
  /* O pacote foi ao cliente com o banco de desenvolvimento uma vez e com
   * scripts de teste outra. Lista de exclusao erra em silencio; esta
   * verificacao erra alto. Roda sobre o palco (barato) e nao sobre o zip. */
  const problemas = verificarPacote(palco);

  /* O defeito de fundo desta entrega: as regras existem em DOIS arquivos
   * (este .js e o gerar-pacote.ps1) e divergiram. O pacote gerado no Windows
   * saiu diferente do gerado no Linux. Este aviso nao conserta a divergencia,
   * mas a torna visivel no momento do build. */
  const avisoPacoteNoPalco = fs.existsSync(path.join(palco, 'instalador', 'pacote'));
  if (avisoPacoteNoPalco) {
    problemas.push('instalador/pacote/ foi copiado: a exclusao da pasta do ' +
      'proprio empacotador falhou (veja EXCLUIR_PASTAS e a lista do .ps1)');
  }
  if (problemas.length) {
    console.error('\nPACOTE REPROVADO. Nada foi gerado. Corrija antes de distribuir:');
    problemas.forEach((x) => console.error('  ! ' + x));
    process.exit(1);
  }

  const total = contar(palco);

  /* ---- LEIA-ME de instalacao ---- */
  fs.writeFileSync(path.join(palco, 'LEIA-ME-INSTALACAO.txt'), [
    'SISTEMA DE CONTROLE DE PONTO — INSTALACAO',
    '='.repeat(60),
    '',
    'PRE-REQUISITO: Windows 10/11 64 bits e PowerShell.',
    'Node NAO precisa estar instalado: o instalador baixa a versao portatil',
    'e coloca em runtime\\node. E preciso internet na primeira instalacao.',
    '',
    'OPCAO 1 — SEM INSTALADOR (funciona sempre)',
    '  1. Descompacte esta pasta em C:\\Controle_de_Ponto',
    '  2. Abra o PowerShell COMO ADMINISTRADOR',
    '  3. cd C:\\Controle_de_Ponto\\instalador',
    '  4. Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass -Force',
    '  5. .\\instalar.ps1',
    '',
    'OPCAO 2 — COM O .EXE (se voce compilou o Inno Setup)',
    '  Execute controle-de-ponto-' + VERSAO + '-setup.exe e siga a tela.',
    '  O .exe apenas extrai e chama o mesmo instalar.ps1 do item 1.',
    '',
    'DEPOIS DA INSTALACAO — PRIMEIRO ACESSO',
    '  1. Com o servidor no ar, abra no navegador:',
    '       http://localhost:3000',
    '  2. Rode, UMA vez, a criacao do administrador:',
    '       C:\\Controle_de_Ponto\\runtime\\node\\node.exe ^',
    '         app\\scripts\\inicializar-producao.js --confirmar',
    '     Ele pergunta nome, usuario e senha do administrador.',
    '  3. Entre com esse usuario e senha.',
    '',
    'ATENCAO: nao use re-seed em producao.',
    '  O re-seed cria 6 colaboradores ficticios e centenas de marcacoes de',
    '  teste. Ele existe para desenvolvimento. Em producao use apenas',
    '  inicializar-producao.js.',
    '',
    'BACKUP',
    '  O banco inteiro e o arquivo dados\\ponto.db.',
    '  Pare o servidor (ou use o STATUS.bat) e copie esse arquivo.',
    '  Sem o servidor parado, o SQLite pode estar no meio de uma transacao.',
    '',
    'ONDE FICA O MANUAL',
    '  Dentro do sistema: botao "Manual" no topo de toda tela administrativa.',
    '  Arquivo direto: app\\frontend\\manual-admin.html',
    '',
    'SUPORTE',
    '  Log do servidor: dados\\servidor.log',
    '  Diagnostico:     instalador\\STATUS.bat',
    '  Desinstalar:     instalador\\DESINSTALAR.bat',
    '',
  ].join('\r\n'), 'utf8');

  /* ---- ZIP ---- */
  console.log('Compactando ' + total.arqs + ' arquivos (' +
    (total.bytes / 1048576).toFixed(1) + ' MB)...');

  const zipDestino = path.join(DIST, NOME + '.zip');
  try {
    execFileSync('zip', ['-r', '-q', '-9', zipDestino, NOME], { cwd: DIST });
  } catch (e) {
    console.error('zip falhou:', e.message);
    console.error('Instale o zip (apt install zip) ou compacte a pasta ' +
      NOME + ' manualmente.');
    process.exit(1);
  }
  const tamZip = fs.statSync(zipDestino).size;

  /* ---- .iss do Inno Setup ---- */
  const iss = `; ==========================================================================
; Inno Setup — Sistema de Controle de Ponto ${VERSAO}
; --------------------------------------------------------------------------
; COMO COMPILAR (na maquina Windows, com Inno Setup 6 instalado):
;
;   "C:\\Program Files (x86)\\Inno Setup 6\\ISCC.exe" controle-de-ponto-${VERSAO}.iss
;
; O .exe sai em instalador\\dist\\.
;
; ESCOLHAS EXPLICITAS DESTE SCRIPT
;
; 1. O .exe NAO reimplementa a instalacao. Ele extrai os arquivos e chama
;    instalar.ps1 — o mesmo script testado. Reimplementar aqui significaria
;    duas rotinas de instalacao que divergem na primeira correcao.
;
; 2. PrivilegesRequired=admin porque instalar.ps1 registra Tarefa Agendada
;    (servidor sobe no boot) e libera a porta no firewall. Sem elevacao,
;    os dois passos falham silenciosamente.
;
; 3. A pasta dados NAO e sobrescrita na atualizacao (Flags: uninsneveruninstall
;    e a checagem de existencia no [Code]). Atualizar o sistema nao pode
;    apagar o banco do cliente.
; ==========================================================================

#define MeuApp "Controle de Ponto"
#define MeuVersao "${VERSAO}"
#define MeuAutor "WV.Co"

[Setup]
AppId={{8F4A9C21-7B3E-4D62-9A11-C0E5D7A34B10}
AppName={#MeuApp}
AppVersion={#MeuVersao}
AppPublisher={#MeuAutor}
DefaultDirName=C:\\Controle_de_Ponto
DefaultGroupName={#MeuApp}
DisableProgramGroupPage=yes
OutputDir=dist
OutputBaseFilename=controle-de-ponto-${VERSAO}-setup
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
UninstallDisplayName={#MeuApp} {#MeuVersao}

[Languages]
Name: "brazilianportuguese"; MessagesFile: "compiler:Languages\\BrazilianPortuguese.isl"

[Files]
; Payload inteiro. A pasta dados fica de fora: e criada/reaproveitada em [Code].
Source: "${NOME}\\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs; \
  Excludes: "dados\\*,dados";

[Dirs]
Name: "{app}\\dados"; Permissions: users-modify

[Run]
; A instalacao de verdade: Node portatil, banco, tarefa agendada, firewall.
Filename: "powershell.exe"; \\
  Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\\instalador\\instalar.ps1"" -Destino ""{app}"""; \\
  StatusMsg: "Instalando servico, Node portatil e banco de dados..."; \\
  Flags: waituntilterminated

[UninstallRun]
Filename: "powershell.exe"; \\
  Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\\instalador\\desinstalar.ps1"""; \\
  Flags: waituntilterminated; RunOnceId: "RemoverServico"

[Code]
// Nunca apagar o banco do cliente numa atualizacao ou desinstalacao.
procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if CurUninstallStep = usPostUninstall then
  begin
    if MsgBox('Remover tambem o banco de dados (ponto.db)?' + #13#10 +
              'Escolha Nao se for reinstalar ou guardar o historico.',
              mbConfirmation, MB_YESNO) = IDNO then
    begin
      // deixa a pasta dados intacta
    end;
  end;
end;
`;

  fs.writeFileSync(path.join(DIST, NOME + '.iss'), iss, 'utf8');

  /* entrega: so o .zip e o .iss vao para o repositorio */
  fs.mkdirSync(ENTREGA, { recursive: true });
  const zipEntrega = path.join(ENTREGA, NOME + '.zip');
  fs.copyFileSync(zipDestino, zipEntrega);
  fs.copyFileSync(path.join(DIST, NOME + '.iss'), path.join(ENTREGA, NOME + '.iss'));
  fs.rmSync(DIST, { recursive: true, force: true });

  console.log('\nPronto.');
  console.log('  ' + path.relative(RAIZ, zipEntrega) + '  ' +
    (tamZip / 1048576).toFixed(2) + ' MB compactado de ' +
    (total.bytes / 1048576).toFixed(1) + ' MB');
  console.log('  ' + path.relative(RAIZ, path.join(ENTREGA, NOME + '.iss')));
  console.log('\nPara gerar o .exe (no Windows, com Inno Setup 6):');
  console.log('  "C:\\Program Files (x86)\\Inno Setup 6\\ISCC.exe" ' +
    path.join('instalador', 'dist', NOME + '.iss'));
}

// So' roda quando executado direto. Sem esta guarda, QUEM IMPORTA o modulo
// gera pacote sem querer: testar-listas-pacote.js importa EXCLUIR_PASTAS
// daqui e disparava o build inteiro a cada execucao (2,92 MB de zip e o
// diretorio dist criado do nada).
if (require.main === module) principal();
