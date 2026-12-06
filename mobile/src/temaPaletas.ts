/**
 * Paletas do Desperta — **dados puros**, sem nenhuma dependência de plataforma.
 *
 * Este arquivo existe para que o portão de contraste (`scripts/verifica-contraste.mjs`)
 * leia os MESMOS hexes que o app usa. Antes ele redeclarava a paleta dentro do
 * script, e a cópia envelheceu: o script media `superficie #1A1A1E` /
 * `textoSecundario #6B6B72` enquanto o app já usava `#161619` / `#63636C`. O
 * resultado era um portão que respondia "36 pares, 0 abaixo do alvo" mesmo
 * depois de alguém trocar um token por um valor reprovado — decoração, não
 * verificação.
 *
 * Fica separado de `tema.ts` de propósito: `tema.ts` importa `useColorScheme`
 * de `react-native`, o que impede um script Node de carregá-lo. Dados de cor
 * não precisam do runtime de UI.
 *
 * A identidade visual NÃO muda aqui: o laranja da marca é exatamente o mesmo nos
 * dois temas, a hierarquia de superfícies é a mesma, nenhum peso/escala muda.
 */

import type { Tema } from './tiposTema';

export const TEMA_ESCURO: Tema = {
  escuro: true,

  fundo: '#0C0C0E',
  superficie: '#161619',
  superficieSecundaria: '#1F1F23',
  scrim: 'rgba(0, 0, 0, 0.6)',

  borda: '#26262B',
  bordaControle: '#6E6E78',

  texto: '#F4F4F6',
  textoSecundario: '#8E8E95',
  textoSuave: '#8E8E95',
  iconeDiscreto: '#6E6E78',

  acento: '#FF5A1F',
  acentoTexto: '#0C0C0E', // 6,27:1 sobre o laranja
  acentoTextoPlano: '#FF5A1F', // 5,79:1 sobre superficie

  perigo: '#DC2626',
  perigoTexto: '#EF4444',
  sucesso: '#22C55E',

  switchDesligado: '#6A6A74', // 3,38:1
};

export const TEMA_CLARO: Tema = {
  escuro: false,

  fundo: '#F4F4F2',
  superficie: '#FFFFFF',
  superficieSecundaria: '#EBEBE8',
  scrim: 'rgba(0, 0, 0, 0.6)',

  borda: '#E2E2DE',
  bordaControle: '#82827A',

  texto: '#111113',
  textoSecundario: '#63636C',
  textoSuave: '#63636C',
  iconeDiscreto: '#70707A',

  acento: '#E54D17',
  acentoTexto: '#111113', // 4,85:1 sobre o laranja
  acentoTextoPlano: '#C2410C', // 4,70:1 sobre o fundo, 5,18:1 sobre superficie

  perigo: '#DC2626',
  perigoTexto: '#B91C1C', // 5,42:1 sobre superficieSecundaria, 5,88:1 sobre o fundo
  sucesso: '#15803D',

  switchDesligado: '#82827A', // 3,52:1
};

/** Exportado para verificação automatizada de contraste; não usar em telas. */
export const PALETAS = { escuro: TEMA_ESCURO, claro: TEMA_CLARO } as const;
