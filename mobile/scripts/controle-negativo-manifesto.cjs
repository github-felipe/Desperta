// Controle negativo do verificador de manifesto: alimenta o introspect real com
// a permissão de alarme exato normal (USE_EXACT_ALARM) REMOVIDA e exige que o
// script falhe. Se continuar verde, a asserção nova não mediria nada.
//
// Uso: node controle-negativo-manifesto.cjs <introspect.json> <verifica-manifest.cjs>
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const [introspect, verificador] = process.argv.slice(2);
if (!introspect || !verificador) {
  console.error('uso: node controle-negativo-manifest.cjs <introspect.json> <verifica-manifest.cjs>');
  process.exit(2);
}

const ALVO = 'android.permission.USE_EXACT_ALARM';
let falhas = 0;
const checar = (nome, ok, det) => {
  console.log(`${ok ? 'OK   ' : 'FALHA'} ${nome}${det ? ' — ' + det : ''}`);
  if (!ok) falhas++;
};

const original = fs.readFileSync(introspect, 'utf8');

// 1. Sanidade: com o introspect intacto o verificador passa.
const verde = spawnSync('node', [verificador, introspect], { encoding: 'utf8' });
checar('introspect intacto: verificador termina em 0', verde.status === 0,
  `exit=${verde.status}`);

// 2. Remove a permissão da árvore e roda de novo. Estrutura do introspect:
//    { modResults: { android: { manifest: { "uses-permission": [ { $: {...} } ] } } } }
const arvore = JSON.parse(original);
let removidas = 0;
(function varrer(no) {
  if (!no || typeof no !== 'object') return;
  if (Array.isArray(no)) return no.forEach(varrer);
  const perm = no['uses-permission'];
  if (Array.isArray(perm)) {
    const restantes = perm.filter((p) => {
      const nome = p && p.$ && p.$['android:name'];
      if (nome === ALVO) { removidas++; return false; }
      return true;
    });
    no['uses-permission'] = restantes;
  }
  Object.values(no).forEach(varrer);
})(arvore);

checar('a permissão existia no introspect (senão o controle não testa nada)',
  removidas > 0, `removidas=${removidas}`);

const torto = path.join(path.dirname(introspect), 'introspect-sem-use-exact-alarm.json');
fs.writeFileSync(torto, JSON.stringify(arvore));
const vermelho = spawnSync('node', [verificador, torto], { encoding: 'utf8' });
const saida = (vermelho.stdout || '') + (vermelho.stderr || '');
checar('sem a permissão: verificador SAI COM 1', vermelho.status === 1,
  `exit=${vermelho.status}`);
checar('sem a permissão: a linha acusada é a USE_EXACT_ALARM',
  /FALHA\s+android\.permission\.USE_EXACT_ALARM/.test(saida),
  saida.split('\n').filter((l) => l.includes(ALVO)).join(' | ') || 'nenhuma linha');

fs.unlinkSync(torto);
console.log(`\n>>> ${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
