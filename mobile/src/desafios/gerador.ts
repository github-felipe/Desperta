import { DesafioConfig } from '../tipos';

export interface Questao {
  titulo: string;
  subtitulo: string;
  enunciado: string;
  resposta: number;
  aceitaNegativo: boolean;
}

function inteiroAleatorio(min: number, max: number): number {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

// Gera questões sempre garantindo resposta inteira para resolver de cabeça ao acordar.
export function gerarQuestao(config: DesafioConfig): Questao {
  const { tipo, dificuldade, opcoes } = config;

  if (tipo === 'aritmetica') {
    const incluirSub = opcoes?.incluir_subtracao ?? true;

    if (dificuldade === 'facil') {
      const a = inteiroAleatorio(2, 9);
      const b = inteiroAleatorio(2, 9);
      const c = inteiroAleatorio(3, 19);
      const usarSub = incluirSub && Math.random() > 0.5 && a * b > c;
      return {
        titulo: 'Aritmética',
        subtitulo: 'Calcule o resultado da expressão',
        enunciado: usarSub ? `${a} × ${b} − ${c}` : `${a} × ${b} + ${c}`,
        resposta: usarSub ? a * b - c : a * b + c,
        aceitaNegativo: false,
      };
    }

    if (dificuldade === 'medio') {
      const a = inteiroAleatorio(4, 12);
      const b = inteiroAleatorio(3, 12);
      const c = inteiroAleatorio(10, 45);
      const usarSub = incluirSub && Math.random() > 0.45 && a * b > c;
      return {
        titulo: 'Aritmética',
        subtitulo: 'Calcule o resultado da expressão',
        enunciado: usarSub ? `${a} × ${b} − ${c}` : `${a} × ${b} + ${c}`,
        resposta: usarSub ? a * b - c : a * b + c,
        aceitaNegativo: false,
      };
    }

    const a = inteiroAleatorio(6, 15);
    const b = inteiroAleatorio(4, 12);
    const c = inteiroAleatorio(3, 9);
    const d = inteiroAleatorio(3, 9);
    const usarSub = incluirSub && Math.random() > 0.45 && a * b > c * d;
    return {
      titulo: 'Aritmética',
      subtitulo: 'Resolva respeitando a multiplicação primeiro',
      enunciado: usarSub ? `${a} × ${b} − ${c} × ${d}` : `${a} × ${b} + ${c} × ${d}`,
      resposta: usarSub ? a * b - c * d : a * b + c * d,
      aceitaNegativo: false,
    };
  }

  if (tipo === 'equacao_1_grau') {
    const permitirNeg = opcoes?.permitir_negativos ?? false;
    // No nível difícil o `a` começa em 4 porque o coeficiente da direita (d) é
    // sorteado em [2, a-2]: com a = 2 ou 3 o intervalo colapsa em d = 2 e
    // a - d = 0, gerando identidades como "2x − 7 = 2x − 7" que nenhum valor
    // resolve — o alarme ficava impossível de desligar. Garantir a >= 4
    // mantém a - d >= 2 e a equação sempre com solução única.
    const a = inteiroAleatorio(dificuldade === 'dificil' ? 4 : 2, dificuldade === 'facil' ? 5 : 9);
    let x = inteiroAleatorio(2, dificuldade === 'facil' ? 8 : 12);
    if (permitirNeg && Math.random() > 0.45) {
      x = -x;
    }
    const b = inteiroAleatorio(2, 16);

    if (dificuldade === 'dificil') {
      const d = inteiroAleatorio(2, a - 2);
      const rhs = (a - d) * x - b;
      const rhsStr = rhs >= 0 ? `+ ${rhs}` : `− ${Math.abs(rhs)}`;
      return {
        titulo: 'Equação de 1º grau',
        subtitulo: 'Encontre o valor de x',
        enunciado: `${a}x − ${b} = ${d}x ${rhsStr}`,
        resposta: x,
        aceitaNegativo: permitirNeg,
      };
    }

    if (dificuldade === 'medio') {
      const c = a * x - b;
      return {
        titulo: 'Equação de 1º grau',
        subtitulo: 'Encontre o valor de x',
        enunciado: `${a}x − ${b} = ${c}`,
        resposta: x,
        aceitaNegativo: permitirNeg,
      };
    }

    const c = a * x + b;
    return {
      titulo: 'Equação de 1º grau',
      subtitulo: 'Encontre o valor de x',
      enunciado: `${a}x + ${b} = ${c}`,
      resposta: x,
      aceitaNegativo: permitirNeg,
    };
  }

  // Equação de 2º grau gerada pelas raízes inteiras r1 e r2:
  // (x - r1)(x - r2) = x² - (r1 + r2)x + (r1 * r2) = 0
  let r1 = inteiroAleatorio(1, dificuldade === 'facil' ? 5 : 8);
  let r2 = inteiroAleatorio(1, dificuldade === 'facil' ? 5 : 8);
  if (dificuldade !== 'facil') {
    r1 = -inteiroAleatorio(1, 5);
  }
  if (r1 === r2) {
    r2 += 2;
  }

  const soma = r1 + r2;
  const produto = r1 * r2;
  const coefB = -soma;
  const coefC = produto;

  const strB = coefB === 0 ? '' : coefB > 0 ? ` + ${coefB}x` : ` − ${Math.abs(coefB)}x`;
  const strC = coefC === 0 ? '' : coefC > 0 ? ` + ${coefC}` : ` − ${Math.abs(coefC)}`;
  const pedirSoma = opcoes?.objetivo === 'soma_raizes';

  return {
    titulo: 'Equação de 2º grau',
    subtitulo: pedirSoma ? 'Informe a soma das raízes (x₁ + x₂)' : 'Informe a maior raiz (x)',
    enunciado: `x²${strB}${strC} = 0`,
    resposta: pedirSoma ? soma : Math.max(r1, r2),
    aceitaNegativo: true,
  };
}
