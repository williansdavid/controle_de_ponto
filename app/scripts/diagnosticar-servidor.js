// ============================================================================
// Diagnostico da estrutura do servidor
// Detecta Express ou roteador HTTP proprio do Node
// Uso: node diagnosticar-servidor.js
// ============================================================================

const fs = require('node:fs');
const path = require('node:path');

const RAIZ = 'C:\\sistema\\Controle_de_Ponto';
const BACKEND = path.join(RAIZ, 'app', 'backend');

console.log('\nDiagnostico do servidor\n');

// 1) package.json do backend
const caminhoPkg = path.join(BACKEND, 'package.json');
if (fs.existsSync(caminhoPkg)) {
  const pkg = JSON.parse(fs.readFileSync(caminhoPkg, 'utf8'));
  console.log('package.json do backend:');
  console.log(`  name:    ${pkg.name || '(sem nome)'}`);
  console.log(`  main:    ${pkg.main || '(sem main)'}`);
  console.log(`  type:    ${pkg.type || 'commonjs'}`);
  console.log('  dependencies:');
  const deps = Object.keys(pkg.dependencies || {});
  const devDeps = Object.keys(pkg.devDependencies || {});
  if (deps.length === 0) console.log('    (nenhuma)');
  for (const d of deps) console.log(`    ${d} ${pkg.dependencies[d]}`);
  if (devDeps.length > 0) {
    console.log('  devDependencies:');
    for (const d of devDeps) console.log(`    ${d} ${pkg.devDependencies[d]}`);
  }
  console.log(`  EXPRESS INSTALADO: ${deps.includes('express') ? 'SIM' : 'NAO'}`);
  console.log(`  scripts:`);
  for (const [k, v] of Object.entries(pkg.scripts || {})) {
    console.log(`    ${k}: ${v}`);
  }
} else {
  console.log('package.json do backend NAO EXISTE.');
}

// 2) node_modules com express
const caminhoExpress = path.join(BACKEND, 'node_modules', 'express');
console.log(`\nexpress em node_modules: ${fs.existsSync(caminhoExpress) ? 'PRESENTE' : 'AUSENTE'}`);

// 3) Arquivos JS do backend
console.log('\nArquivos do backend:\n');

function listar(dir, prefixo = '') {
  if (!fs.existsSync(dir)) return;
  const itens = fs.readdirSync(dir, { withFileTypes: true });
  for (const item of itens) {
    if (item.name === 'node_modules' || item.name.startsWith('.')) continue;
    const completo = path.join(dir, item.name);
    if (item.isDirectory()) {
      console.log(`${prefixo}[dir] ${item.name}/`);
      listar(completo, prefixo + '  ');
    } else if (item.name.endsWith('.js') || item.name.endsWith('.mjs')) {
      const bytes = fs.statSync(completo).size;
      console.log(`${prefixo}${item.name}  (${bytes} bytes)`);
    }
  }
}

listar(BACKEND);

// 4) Procurar pistas de Express ou http.createServer nos arquivos
console.log('\nPistas de framework:\n');

function procurar(dir) {
  if (!fs.existsSync(dir)) return;
  const itens = fs.readdirSync(dir, { withFileTypes: true });
  for (const item of itens) {
    if (item.name === 'node_modules' || item.name.startsWith('.')) continue;
    const completo = path.join(dir, item.name);
    if (item.isDirectory()) {
      procurar(completo);
    } else if (item.name.endsWith('.js')) {
      const texto = fs.readFileSync(completo, 'utf8');
      const achados = [];
      if (texto.includes("require('express')") || texto.includes('require("express")')) achados.push('EXPRESS');
      if (texto.includes('http.createServer')) achados.push('http.createServer');
      if (texto.includes('app.listen')) achados.push('app.listen');
      if (texto.includes('server.listen')) achados.push('server.listen');
      if (texto.includes('createServer')) achados.push('createServer');
      if (texto.includes('router.get') || texto.includes('.get(')) achados.push('.get(');
      if (texto.includes('router.post') || texto.includes('.post(')) achados.push('.post(');
      if (achados.length > 0) {
        const rel = path.relative(BACKEND, completo);
        console.log(`  ${rel}: ${[...new Set(achados)].join(', ')}`);
      }
    }
  }
}

procurar(BACKEND);

// 5) Arquivo de servidor provavel
console.log('\nArquivos candidatos a servidor:\n');
for (const nome of ['server.js', 'servidor.js', 'app.js', 'index.js', 'main.js']) {
  const completo = path.join(BACKEND, nome);
  if (fs.existsSync(completo)) {
    console.log(`  ENCONTRADO: ${nome}`);
  }
}
for (const nome of ['server.js', 'servidor.js', 'app.js']) {
  const completo = path.join(BACKEND, 'src', nome);
  if (fs.existsSync(completo)) {
    console.log(`  ENCONTRADO: src/${nome}`);
  }
}

console.log('\nFim do diagnostico.\n');