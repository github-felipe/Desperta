// Verifica pares de contraste WCAG 2.x (luminância relativa) entre tokens do tema.
function lin(c) {
  const v = c / 255;
  return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}
function lum(hex) {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}
function ratio(a, b) {
  const la = lum(a), lb = lum(b);
  const hi = Math.max(la, lb), lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

const escuro = {
  fundo: '#0C0C0E', superficie: '#1A1A1E', superficieSecundaria: '#222228',
  borda: '#2A2A30', bordaControle: '#6E6E78',
  texto: '#F4F4F6', textoSecundario: '#8E8E95',
  acento: '#FF5A1F', acentoTexto: '#0C0C0E', acentoTextoPlano: '#FF5A1F',
  perigo: '#DC2626', perigoTexto: '#EF4444', sucesso: '#22C55E',
  switchDesligado: '#6A6A74', iconeDiscreto: '#6E6E78',
};
const claro = {
  fundo: '#F4F4F2', superficie: '#FFFFFF', superficieSecundaria: '#ECECE8',
  borda: '#E2E2DE', bordaControle: '#82827A',
  texto: '#111113', textoSecundario: '#63636C',
  acento: '#E54D17', acentoTexto: '#111113', acentoTextoPlano: '#C2410C',
  perigo: '#DC2626', perigoTexto: '#B91C1C', sucesso: '#15803D',
  switchDesligado: '#82827A', iconeDiscreto: '#70707A',
};
const atualEscuro = {
  fundo: '#0C0C0E', superficie: '#161619', superficieSecundaria: '#1F1F23',
  borda: '#26262B', texto: '#F4F4F6', textoSecundario: '#8E8E95', textoSuave: '#52525B',
  acento: '#FF5A1F', acentoTexto: '#FFFFFF', perigo: '#EF4444', sucesso: '#22C55E',
  switchDesligado: '#2C2C32',
};
const atualClaro = {
  fundo: '#F4F4F2', superficie: '#FFFFFF', superficieSecundaria: '#EBEBE8',
  borda: '#E2E2DE', texto: '#111113', textoSecundario: '#6B6B72', textoSuave: '#A1A1AA',
  acento: '#E54D17', acentoTexto: '#FFFFFF', perigo: '#DC2626', sucesso: '#16A34A',
  switchDesligado: '#D4D4D8',
};

const pares = [
  // [nome, fundo-token, texto-token, alvo]
  ['texto/fundo', 'texto', 'fundo', 4.5],
  ['texto/superficie', 'texto', 'superficie', 4.5],
  ['textoSecundario/fundo', 'textoSecundario', 'fundo', 4.5],
  ['textoSecundario/superficie', 'textoSecundario', 'superficie', 4.5],
  ['textoSecundario/superficieSecundaria', 'textoSecundario', 'superficieSecundaria', 4.5],
  ['acentoTexto/acento (rótulo botão)', 'acentoTexto', 'acento', 4.5],
  ['acentoTextoPlano/fundo', 'acentoTextoPlano', 'fundo', 4.5],
  ['acentoTextoPlano/superficie', 'acentoTextoPlano', 'superficie', 4.5],
  ['perigoTexto/fundo (erro)', 'perigoTexto', 'fundo', 4.5],
  ['perigoTexto/superficie', 'perigoTexto', 'superficie', 4.5],
  ['#FFFFFF/perigo (botão excluir)', null, 'perigo', 4.5],
  ['bordaControle/superficie (1.4.11)', 'bordaControle', 'superficie', 3.0],
  ['bordaControle/fundo (1.4.11)', 'bordaControle', 'fundo', 3.0],
  ['switchDesligado/fundo (1.4.11)', 'switchDesligado', 'fundo', 3.0],
  ['switchDesligado/superficie (1.4.11)', 'switchDesligado', 'superficie', 3.0],
  ['iconeDiscreto/superficie (1.4.11)', 'iconeDiscreto', 'superficie', 3.0],
  ['sucesso/superficie (ícone)', 'sucesso', 'superficie', 3.0],
  ['borda/fundo (DECORATIVA - não precisa 3:1)', 'borda', 'fundo', 0],
];

function checar(nome, tema, label) {
  const falhas = [];
  for (const [desc, fg, bg, alvo] of pares) {
    const corFg = fg === null ? '#FFFFFF' : tema[fg];
    const corBg = tema[bg];
    if (!corFg || !corBg) { falhas.push(`${desc}: token ausente`); continue; }
    const r = ratio(corFg, corBg);
    const ok = r >= alvo;
    const linha = `${ok ? 'OK  ' : 'FALHA'} ${desc.padEnd(48)} ${r.toFixed(2)}:1 (alvo ${alvo})`;
    console.log(`  [${label}] ${linha}`);
    if (!ok) falhas.push(`${desc} = ${r.toFixed(2)}:1 (alvo ${alvo})`);
  }
  return falhas;
}

console.log('=== TEMA ATUAL (antes) — histórico, o problema que motivou a mudança ===');
const fAtual = checar('atual', atualEscuro, 'escuro').concat(checar('atual', atualClaro, 'claro'));
console.log(`\n>>> reprovações no tema atual: ${fAtual.length}`);
fAtual.forEach((f) => console.log('    - ' + f));

console.log('\n=== TEMA V2 (proposto pelo designer) ===');
const fV2 = checar('v2', escuro, 'escuro').concat(checar('v2', claro, 'claro'));
console.log(`\n>>> reprovações no tema v2: ${fV2.length}`);
fV2.forEach((f) => console.log('    - ' + f));

// textoSuave atual como placeholder (o que o app usa hoje)
console.log('\n=== textoSuave atual (placeholder/ícone) ===');
for (const [label, t] of [['escuro', atualEscuro], ['claro', atualClaro]]) {
  console.log(`  ${label}: textoSuave/superficie = ${ratio(t.textoSuave, t.superficie).toFixed(2)}:1 | textoSuave/fundo = ${ratio(t.textoSuave, t.fundo).toFixed(2)}:1`);
}
// linha desativada com opacity 0.48 (o que existe hoje)
console.log('\n=== opacity 0.48 na linha desativada (bug do designer) ===');
function mistura(fg, bg, a) {
  const p = (h) => [1, 3, 5].map((i) => parseInt(h.replace('#', '').slice(i - 1, i + 1), 16));
  const [r1, g1, b1] = p(fg), [r2, g2, b2] = p(bg);
  const mix = (x, y) => Math.round(x * a + y * (1 - a));
  return '#' + [mix(r1, r2), mix(g1, g2), mix(b1, b2)].map((v) => v.toString(16).padStart(2, '0')).join('');
}
for (const [label, t] of [['escuro', atualEscuro], ['claro', atualClaro]]) {
  const meta = mistura(t.textoSecundario, t.superficie, 0.48);
  const hora = mistura(t.texto, t.superficie, 0.48);
  console.log(`  ${label}: meta ${ratio(meta, t.fundo).toFixed(2)}:1 | horário ${ratio(hora, t.fundo).toFixed(2)}:1`);
}

// O veredito é sobre o TEMA ATUAL (v2). O bloco "antes" acima é histórico e
// existe para provar que o problema era real — imprimi-lo com "FALHA" num run
// verde confundiria. Aqui o exit code reflete só o estado de agora.
console.log('');
if (fV2.length === 0) {
  console.log(`>>> tema atual: ${pares.length * 2} pares verificados, 0 abaixo do alvo`);
  process.exit(0);
}
console.log(`>>> tema atual: ${fV2.length} par(es) abaixo do alvo — CORRIGIR`);
fV2.forEach((f) => console.log('    - ' + f));
process.exit(1);
