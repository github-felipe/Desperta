// Verifica o gerador COMPILADO (o mesmo código que roda no app).
// Uso: node scripts/verifica-gerador.cjs <caminho-para-o-gerador-compilado>
//
// Cada tipo é reavaliado por um parser INDEPENDENTE do gerador:
//   aritmetica      -> avalia a expressão (precedência normal)
//   equacao_1_grau  -> resolve A x ± B = C x ± D  (detecta identidade/impossível)
//   equacao_2_grau  -> acha as raízes reais de x² + Bx + C e confere o pedido
//
// Cuidado de método: o "menos" dos enunciados é U+2212 (MENOS SINAL), não o
// hífen ASCII. Normalizar antes de parsear — sem isso o parser acusa erro em
// tudo e o relatório mente.
const alvo = process.argv[2];
if (!alvo) {
  console.error('uso: node verifica-gerador.cjs <gerador.js compilado>');
  process.exit(2);
}
const { gerarQuestao } = require(alvo);

/** Quebra "3x - 12 + 4" em [{coef,valor}] já com sinal aplicado. */
function termos(expr) {
  // U+2212 -> '-', junta tudo em tokens alternando sinal e número
  const s = expr.replace(/\u2212/g, '-').replace(/\s+/g, ' ').trim();
  const brutos = s.replace(/([+-])/g, ' $1 ').split(/\s+/).filter(Boolean);
  const saida = [];
  let sinal = 1;
  for (const t of brutos) {
    if (t === '+') { sinal = 1; continue; }
    if (t === '-') { sinal = -1; continue; }
    const temX = t.endsWith('x');
    const corpo = temX ? t.slice(0, -1) : t;
    const n = corpo === '' ? 1 : Number(corpo);
    if (!Number.isFinite(n)) throw new Error(`token nao numerico "${t}" em "${expr}"`);
    saida.push({ coef: temX ? sinal * n : 0, valor: temX ? 0 : sinal * n, temX });
    sinal = 1;
  }
  return saida;
}

function somaCoefs(expr) {
  let coefX = 0;
  let constante = 0;
  for (const t of termos(expr)) {
    coefX += t.coef;
    constante += t.valor;
  }
  return { coefX, constante };
}

function resolver(enunciado) {
  const [lhs, rhs] = enunciado.split('=').map((p) => p.trim());
  const L = somaCoefs(lhs);
  const R = somaCoefs(rhs);
  const coefX = L.coefX - R.coefX;
  const constante = R.constante - L.constante;
  if (coefX === 0) return { tipo: constante === 0 ? 'identidade' : 'impossivel' };
  return { tipo: 'unica', solucao: constante / coefX };
}

function avaliarAritmetica(enunciado) {
  const s = enunciado.replace(/\u2212/g, '-').replace(/×/g, '*').replace(/\s+/g, '');
  if (!/^[0-9+\-*]+$/.test(s)) throw new Error('expressao inesperada: ' + enunciado);
  return eval(s); // expressão restrita a dígitos e + - * : precedência é a da linguagem
}

function raizesReais(enunciado) {
  const s = enunciado.replace(/\s*=\s*0$/, '').trim();
  if (!s.startsWith('x²')) throw new Error('2grau inesperado: ' + enunciado);
  const { coefX: b, constante: c } = somaCoefs(s.slice(2));
  const disc = b * b - 4 * c;
  if (disc < 0) return null;
  const r = Math.sqrt(disc);
  return [(-b + r) / 2, (-b - r) / 2];
}

const N = 60000;
const casos = [];
for (const tipo of ['aritmetica', 'equacao_1_grau', 'equacao_2_grau']) {
  for (const dificuldade of ['facil', 'medio', 'dificil']) {
    casos.push({ tipo, dificuldade, opcoes: {} });
    casos.push({ tipo, dificuldade, opcoes: { permitir_negativos: true, incluir_subtracao: true } });
    casos.push({ tipo, dificuldade, opcoes: { objetivo: 'soma_raizes' } });
  }
}

let falhas = 0;
let totalAmostras = 0;
// A invariante que o campo de resposta (card B2-A) usa como portão: se uma
// questão tem resposta inteira, o campo recusa separador decimal. O campo está
// certo em confiar nisso só enquanto isto aqui for verdade — então é aqui que a
// invariante é medida, e não só comentada no arquivo da tela.
let naoInteiras = 0;
const exemplosNaoInteiras = [];
for (const base of casos) {
  let ident = 0;
  let imposs = 0;
  let erradas = 0;
  const exemplos = [];
  for (let i = 0; i < N; i++) {
    const q = gerarQuestao({
      id: 'x', categoria: 'matematica', quantidade: 1,
      tipo: base.tipo, dificuldade: base.dificuldade, opcoes: base.opcoes,
    });
    totalAmostras++;
    if (!Number.isInteger(q.resposta)) {
      naoInteiras++;
      if (exemplosNaoInteiras.length < 3) {
        exemplosNaoInteiras.push(`${base.tipo}/${base.dificuldade} "${q.enunciado}" -> ${q.resposta}`);
      }
    }
    if (base.tipo === 'aritmetica') {
      const real = avaliarAritmetica(q.enunciado);
      if (real !== q.resposta) {
        erradas++;
        if (exemplos.length < 3) exemplos.push(`ERRADA "${q.enunciado}" -> ${real} != ${q.resposta}`);
      }
    } else if (base.tipo === 'equacao_1_grau') {
      const r = resolver(q.enunciado);
      if (r.tipo === 'identidade') { ident++; if (exemplos.length < 3) exemplos.push(`IDENT "${q.enunciado}"`); }
      else if (r.tipo === 'impossivel') { imposs++; if (exemplos.length < 3) exemplos.push(`IMPOSSIVEL "${q.enunciado}"`); }
      else if (r.solucao !== q.resposta) {
        erradas++;
        if (exemplos.length < 3) exemplos.push(`ERRADA "${q.enunciado}" -> ${r.solucao} != ${q.resposta}`);
      }
    } else {
      const rs = raizesReais(q.enunciado);
      if (!rs) { imposs++; if (exemplos.length < 3) exemplos.push(`SEM RAIZ REAL "${q.enunciado}"`); continue; }
      const pedirSoma = base.opcoes.objetivo === 'soma_raizes';
      // raízes são inteiras por construção; compara com tolerância para não
      // acusar erro por ruído de ponto flutuante em raízes negativas.
      const esperado = pedirSoma ? rs[0] + rs[1] : Math.max(rs[0], rs[1]);
      if (Math.abs(esperado - q.resposta) > 1e-9) {
        erradas++;
        if (exemplos.length < 3) exemplos.push(`ERRADA "${q.enunciado}" -> ${esperado} != ${q.resposta}`);
      }
    }
  }
  const label = `${base.tipo}/${base.dificuldade} ${JSON.stringify(base.opcoes)}`;
  const total = ident + imposs + erradas;
  if (total > 0) {
    falhas++;
    console.log(`FALHA ${label.padEnd(56)} ident=${ident} imposs=${imposs} erradas=${erradas}`);
    exemplos.forEach((e) => console.log('        ' + e));
  } else {
    console.log(`OK    ${label.padEnd(56)} ${N} amostras coerentes`);
  }
}

console.log(`\n>>> ${falhas} combinacao(oes) com defeito | ${totalAmostras} questoes verificadas`);
if (naoInteiras > 0) {
  console.log(`FALHA invariante de resposta inteira: ${naoInteiras} de ${totalAmostras} questoes com resposta nao-inteira — o campo de resposta (B2-A) tranca o decimal com base nisso e passaria a recusar a resposta certa.`);
  exemplosNaoInteiras.forEach((e) => console.log('        ' + e));
  falhas++;
} else {
  console.log(`OK    toda resposta e inteira (${totalAmostras} questoes) — invariante do campo de resposta (B2-A)`);
}
process.exit(falhas === 0 ? 0 : 1);
