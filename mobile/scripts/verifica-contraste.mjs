// Verifica pares de contraste WCAG 2.x (luminância relativa) entre tokens do tema.
//
// **A paleta é LIDA do app, não redeclarada aqui.** Até esta correção o script
// trazia três cópias à mão dos hexes (`escuro`, `claro`, `atualEscuro`,
// `atualClaro`) e media essas cópias: com `textoSecundario` do escuro trocado
// para `#3A3A3E` (2,4:1, texto quase invisível) ele respondia "36 pares
// verificados, 0 abaixo do alvo" e saía com 0. Um portão que aprova o defeito
// que existe para pegar é decoração — e pior, foi ele que fez a QA reportar
// `4,43` onde o app mede `4,98`, gerando tarefa errada para outra pessoa.
//
// A paleta mora em `src/temaPaletas.ts` (dados puros, sem `react-native`), que
// é o arquivo que `src/tema.ts` consome. Mudar um token lá muda o que este
// portão mede — sem editar uma linha daqui.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
function mistura(fg, bg, a) {
  const p = (h) => [1, 3, 5].map((i) => parseInt(h.replace('#', '').slice(i - 1, i + 1), 16));
  const [r1, g1, b1] = p(fg), [r2, g2, b2] = p(bg);
  const mix = (x, y) => Math.round(x * a + y * (1 - a));
  return '#' + [mix(r1, r2), mix(g1, g2), mix(b1, b2)].map((v) => v.toString(16).padStart(2, '0')).join('');
}

// --- carrega a paleta REAL do app -------------------------------------------
const aqui = path.dirname(fileURLToPath(import.meta.url));
const raiz = path.resolve(aqui, '..');

/**
 * `temaPaletas.ts` é TypeScript com tipos. Em vez de exigir um passo de build
 * antes do portão (o `verificar.cjs` roda este script direto), extraio os dois
 * objetos literais do texto. A extração falha alto se o formato mudar — melhor
 * um erro de parsing visível do que voltar a medir uma cópia silenciosa.
 */
function lerPaletas() {
  const fonte = readFileSync(path.join(raiz, 'src', 'temaPaletas.ts'), 'utf8');
  const pegar = (nome) => {
    const m = fonte.match(new RegExp(`export const ${nome}[^=]*=\\s*\\{([\\s\\S]*?)\\n\\};`));
    if (!m) throw new Error(`não achei o objeto ${nome} em src/temaPaletas.ts`);
    const obj = {};
    for (const par of m[1].matchAll(/(\w+):\s*'([^']+)'/g)) {
      obj[par[1]] = par[2];
    }
    if (Object.keys(obj).length < 10) {
      throw new Error(`${nome} saiu com ${Object.keys(obj).length} chaves — parsing quebrou`);
    }
    return obj;
  };
  return { escuro: pegar('TEMA_ESCURO'), claro: pegar('TEMA_CLARO') };
}

const PALETAS = lerPaletas();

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

const falhas = [];

function checar(tema, label) {
  for (const [desc, fg, bg, alvo] of pares) {
    const corFg = fg === null ? '#FFFFFF' : tema[fg];
    const corBg = tema[bg];
    if (!corFg || !corBg) {
      falhas.push(`${label} · ${desc}: token ausente`);
      continue;
    }
    const r = ratio(corFg, corBg);
    const ok = r >= alvo;
    console.log(`  [${label}] ${ok ? 'OK  ' : 'FALHA'} ${desc.padEnd(48)} ${r.toFixed(2)}:1 (alvo ${alvo})`);
    if (!ok) falhas.push(`${label} · ${desc} = ${r.toFixed(2)}:1 (alvo ${alvo})`);
  }
}

/**
 * Os pares COMPOSTOS do estado `busy` dos banners.
 *
 * `opacity: 0.75` num `Pressable` cujo pai é `superficieSecundaria` não é um par
 * de tokens: o grupo é achatado e composto a 75% sobre o cinza. O gate de pares
 * simples não enxerga isso — e foi exatamente ali que o R3/R6 reprovou (4,00 no
 * escuro, 3,03 no claro, com rótulo 14/600 pedindo 4,5).
 *
 * O remédio troca a opacidade por cor: em `busy` o preenchimento vira
 * `superficieSecundaria` e a tinta vira `textoSecundario`. Esse par É renderizado,
 * então é ele que o gate exige. O composto de 0,75 é medido e IMPRESSO — é o
 * número que reprovou, mantido à vista para o próximo leitor entender por que a
 * cor foi trocada — mas não vira veredito, porque nenhum caminho de código o
 * produz mais.
 */
function checarBusy(tema, label) {
  const fundo = tema.superficieSecundaria;
  // Modelo do React Native: o grupo inteiro é achatado e composto a 75% sobre o
  // pai. Tinta e preenchimento efetivos herdam essa mistura com a superfície.
  const fgEfetivo = mistura(tema.acentoTexto, fundo, 0.75);
  const bgEfetivo = mistura(tema.acento, fundo, 0.75);
  const composto = ratio(fgEfetivo, bgEfetivo);
  console.log(
    `  [${label}] ${'busy composto 0.75 (histórico — não é renderizado)'.padEnd(48)} ` +
      `${composto.toFixed(2)}:1 (reprovava 4.5)`,
  );

  // O par que o código realmente pinta em `busy` — este É obrigatório.
  const caminhoCorreto = ratio(tema.textoSecundario, tema.superficieSecundaria);
  const ok = caminhoCorreto >= 4.5;
  console.log(
    `  [${label}] ${ok ? 'OK  ' : 'FALHA'} ${'busy por cor (textoSecundario/superf2)'.padEnd(48)} ` +
      `${caminhoCorreto.toFixed(2)}:1 (alvo 4.5)`,
  );
  if (!ok) falhas.push(`${label} · busy por cor = ${caminhoCorreto.toFixed(2)}:1 (alvo 4.5)`);
}

/**
 * Guarda de código: `busy` voltar a ser opacidade derruba o contraste sem mexer
 * em nenhum token, então o gate de pares nunca saberia. Aqui o portão lê o
 * fonte dos dois banners e recusa a expressão que causou o defeito.
 *
 * Cobre as duas formas que existiam: `opacity: pressed || pedindoExato ? 0.75 : 1`
 * e a variante com `resincronizando`.
 */
function guardaBusySemOpacidade() {
  const alvos = ['src/telas/TelaAlarmes.tsx'];
  const proibidos = [/opacity:\s*pressed\s*\|\|\s*pedindoExato/, /opacity:\s*pressed\s*\|\|\s*resincronizando/];
  let achou = 0;
  for (const rel of alvos) {
    const fonte = readFileSync(path.join(raiz, rel), 'utf8');
    for (const p of proibidos) {
      if (p.test(fonte)) {
        falhas.push(`${rel} · busy ainda usa opacity (${p}) — troque a COR, não a opacidade`);
        achou++;
      }
    }
  }
  console.log(
    `  ${achou === 0 ? 'OK  ' : 'FALHA'} ${'guarda: busy sem opacity no fonte'.padEnd(48)} ` +
      `${achou} ocorrência(s)`,
  );
}

console.log(`=== TEMA DO APP — lido de src/temaPaletas.ts ===`);
checar(PALETAS.escuro, 'escuro');
checar(PALETAS.claro, 'claro');
checarBusy(PALETAS.escuro, 'escuro');
checarBusy(PALETAS.claro, 'claro');
guardaBusySemOpacidade();

console.log('');
if (falhas.length === 0) {
  console.log(`>>> tema atual: ${pares.length * 2 + 5} pares verificados, 0 abaixo do alvo`);
  process.exit(0);
}
console.log(`>>> tema atual: ${falhas.length} par(es) abaixo do alvo — CORRIGIR`);
falhas.forEach((f) => console.log('    - ' + f));
process.exit(1);
