// Normalização de entrada numérica do desafio.
//
// O teclado do Android não tem tecla de sinal no modo `numeric`, e o iOS usa o
// sinal tipográfico "−" (U+2212) em alguns layouts. A entrada é portanto tratada
// como texto livre: filtramos os caracteres aceitos aqui e convertemos o que o
// usuário digitou em número na hora de comparar.
//
// Questão de resposta INTEIRA (todas as que o gerador produz hoje) não aceita
// separador decimal: sem isso o campo exibia "1,333333" e o app respondia
// "Resposta incorreta" sem nunca dizer que a resposta é inteira. O modo é
// opcional de propósito — quem chamar sem opções continua vendo o filtro
// decimal, que é o que uma questão fracionária precisaria.

const SINAIS = ['−', '–', '—', '‐'];

export interface OpcoesEntrada {
  /**
   * `true` quando a questão só admite inteiro: o separador decimal é descartado
   * junto com tudo o que vier depois dele, e nunca chega a ser exibido.
   *
   * Cortar a cauda (em vez de remover só o caractere) é o que torna `15,0` em
   * `15` — o jeito honesto de escrever um inteiro — em vez de `150`.
   */
  inteiro?: boolean;
}

/** Mantém apenas dígitos, um sinal negativo à esquerda e um separador decimal. */
export function normalizarEntradaNumerica(texto: string, opcoes: OpcoesEntrada = {}): string {
  let limpo = texto;
  for (const sinal of SINAIS) {
    limpo = limpo.split(sinal).join('-');
  }
  limpo = limpo.replace(/[^0-9,.-]/g, '');

  // Um único sinal, sempre à esquerda; o restante dos hifens é descartado.
  const negativo = limpo.startsWith('-');
  const semSinal = limpo.replace(/-/g, '');
  const comVirgula = semSinal.replace(/\./g, ',');

  // No modo inteiro a parte fracionária inteira cai fora: `1,5` -> `1`,
  // `15,0` -> `15`, `3.7` -> `3`. O usuário vê o número que ele quis escrever
  // antes da vírgula, em vez de os dígitos colarem um no outro (`150`).
  const corte = opcoes.inteiro ? comVirgula.indexOf(',') : -1;
  const admissivel = corte >= 0 ? comVirgula.slice(0, corte) : comVirgula;

  const partes = admissivel.split(',');
  const inteiro = partes[0] ?? '';
  const decimal = partes.slice(1).join('');

  const corpo = decimal.length > 0 ? `${inteiro},${decimal}` : inteiro;
  return negativo ? `-${corpo}` : corpo;
}

/**
 * O texto digitado tentou usar separador decimal?
 *
 * Lido no `onChangeText` ANTES da normalização: é o único instante em que a
 * vírgula existe, porque o campo não a exibe mais. Serve para explicar o motivo
 * do erro em vez de acusar "Resposta incorreta".
 */
export function temSeparadorDecimal(texto: string): boolean {
  return /[.,]/.test(texto);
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
