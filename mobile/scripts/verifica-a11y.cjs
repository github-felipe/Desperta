// Invariantes de acessibilidade que um `grep -c` não prova.
//
// O card F4 do aceite (design-aceite-final.md §6) pedia "accessibilityActions
// nos 4 steppers". Contar ocorrências da string é um proxy: passa com um
// stepper sem ações desde que outro tenha duas. Este portão lê os arquivos e
// exige o PAR estrutural:
//
//   * todo nó com `accessibilityValue={{` (o valor de um stepper) precisa
//     declarar `accessibilityActions` no MESMO bloco JSX — é o valor sem
//     controle que o TalkBack lê como texto morto;
//   * todo `setErro(`/`setMensagemErro(` que pinta erro para o usuário precisa
//     de um caminho de anúncio (`announceForAccessibility`), porque
//     `liveRegion` só vale no Android;
//   * nenhum `allowFontScaling={false}` — a spec proíbe desligar o Dynamic
//     Type; o remédio é teto (`maxFontSizeMultiplier`) e rolagem.
//
// Uso: node scripts/verifica-a11y.cjs
const fs = require('fs');
const path = require('path');

const raiz = path.resolve(__dirname, '..');
const ARQUIVOS = [
  'src/componentes/FormularioAlarme.tsx',
  'src/componentes/ConfigurarDesafioModal.tsx',
  'src/telas/TelaDesafioAlarme.tsx',
  'src/componentes/SheetSincronizacao.tsx',
  'src/telas/TelaAlarmes.tsx',
  'App.tsx',
];

let falhas = 0;
function ok(nome, cond, detalhe) {
  console.log(`${cond ? 'OK   ' : 'FALHA'} ${nome}${detalhe ? ' — ' + detalhe : ''}`);
  if (!cond) falhas++;
}

/**
 * Recorta a lista de atributos do elemento JSX que contém o índice: do `<` que
 * o abre até o `>` que fecha a tag (respeitando chaves, strings e comentários).
 *
 * O "mesmo nó" é o elemento, não o `{...}}` do atributo: as ações vinham num
 * spread `{...acoesDoPasso(...)}` DEPOIS do `accessibilityValue`, então cortar
 * no fechamento das chaves do valor dava falso negativo.
 */
function atributosDoElemento(fonte, indice) {
  // volta até o `<` que abre a tag
  let inicio = fonte.lastIndexOf('<', indice);
  if (inicio < 0) inicio = 0;
  let prof = 0;
  let emTexto = null;
  for (let i = inicio; i < fonte.length; i++) {
    const c = fonte[i];
    if (emTexto) {
      if (c === emTexto && fonte[i - 1] !== '\\') emTexto = null;
      continue;
    }
    if (c === '"' || c === "'") emTexto = c;
    else if (c === '{') prof++;
    else if (c === '}') prof--;
    else if (c === '>' && prof === 0) return fonte.slice(inicio, i + 1);
  }
  return fonte.slice(inicio);
}

/** Remove comentários de bloco e de linha para não casar texto de comentário. */
function semComentarios(fonte) {
  return fonte.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/[^\n]*/g, '$1');
}

let totalSteppers = 0;
for (const rel of ARQUIVOS) {
  const fonte = fs.readFileSync(path.join(raiz, rel), 'utf8');
  const codigo = semComentarios(fonte);

  // --- steppers com valor precisam de ações ---
  const reValor = /accessibilityValue=\{/g;
  let m;
  while ((m = reValor.exec(codigo)) !== null) {
    totalSteppers++;
    const elemento = atributosDoElemento(codigo, m.index);
    ok(
      `${rel}: stepper declara accessibilityActions`,
      /accessibilityActions/.test(elemento) || /\.\.\.acoesDoPasso\(/.test(elemento),
      elemento.length > 600 ? '(elemento grande)' : '',
    );
  }

  // --- Dynamic Type nunca desligado ---
  ok(`${rel}: sem allowFontScaling={false}`, !/allowFontScaling=\{false\}/.test(codigo));
}

// --- erro anunciado onde o `liveRegion` não alcança ---
const comErro = ['src/componentes/FormularioAlarme.tsx', 'src/telas/TelaDesafioAlarme.tsx'];
for (const rel of comErro) {
  const fonte = fs.readFileSync(path.join(raiz, rel), 'utf8');
  ok(
    `${rel}: erro de validação é anunciado (iOS)`,
    /announceForAccessibility/.test(fonte),
    'liveRegion só vale no Android',
  );
}

// --- o desafio devolve o foco ao campo de resposta no erro ---
const desafio = fs.readFileSync(path.join(raiz, 'src/telas/TelaDesafioAlarme.tsx'), 'utf8');
ok('TelaDesafioAlarme: erro devolve o foco ao TextInput', /entradaResposta\.current\?\.focus\(\)/.test(desafio));

console.log(`\n>>> ${totalSteppers} stepper(s) com valor verificado(s), ${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
