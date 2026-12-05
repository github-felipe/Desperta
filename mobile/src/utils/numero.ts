// Normalização de entrada numérica do desafio.
//
// O teclado do Android não tem tecla de sinal no modo `numeric`, e o iOS usa o
// sinal tipográfico "−" (U+2212) em alguns layouts. A entrada é portanto tratada
// como texto livre: filtramos os caracteres aceitos aqui e convertemos o que o
// usuário digitou em número na hora de comparar.

const SINAIS = ['−', '–', '—', '‐'];

/** Mantém apenas dígitos, um sinal negativo à esquerda e um separador decimal. */
export function normalizarEntradaNumerica(texto: string): string {
  let limpo = texto;
  for (const sinal of SINAIS) {
    limpo = limpo.split(sinal).join('-');
  }
  limpo = limpo.replace(/[^0-9,.-]/g, '');

  // Um único sinal, sempre à esquerda; o restante dos hifens é descartado.
  const negativo = limpo.startsWith('-');
  const semSinal = limpo.replace(/-/g, '');
  const comVirgula = semSinal.replace(/\./g, ',');
  const partes = comVirgula.split(',');
  const inteiro = partes[0] ?? '';
  const decimal = partes.slice(1).join('');

  const corpo = decimal.length > 0 ? `${inteiro},${decimal}` : inteiro;
  return negativo ? `-${corpo}` : corpo;
}

/** Converte a entrada filtrada em número; `null` quando ainda não há número válido. */
export function paraNumero(texto: string): number | null {
  const limpo = texto.replace(',', '.').trim();
  if (limpo === '' || limpo === '-' || limpo === '.' || limpo === '-.') {
    return null;
  }
  const valor = Number(limpo);
  return Number.isFinite(valor) ? valor : null;
}

/** Inverte o sinal da resposta digitada (o botão ± da tela de desafio). */
export function inverterSinal(texto: string): string {
  if (texto.startsWith('-')) {
    return texto.slice(1);
  }
  return `-${texto}`;
}
