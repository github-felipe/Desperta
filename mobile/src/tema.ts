import { useColorScheme } from 'react-native';

/**
 * Tema do app.
 *
 * A identidade visual NÃO muda: o laranja é exatamente o mesmo nos dois temas,
 * a hierarquia de superfícies é a mesma, nenhum raio/peso/escala muda. O que
 * mudou foi a **tinta sobre o laranja**, a **leitura do texto secundário** e a
 * separação entre "divisória decorativa" e "limite de controle" — que falhavam
 * contraste (WCAG 1.4.3 e 1.4.11).
 *
 * Todos os pares que a UI usa foram verificados numericamente (WCAG 2.x,
 * luminância relativa) por `scripts/verifica-contraste.mjs`.
 */

export interface Tema {
  escuro: boolean;

  // --- superfícies ---
  /** Fundo da tela. */
  fundo: string;
  /** Cartão / linha de lista / grupo de ajustes. */
  superficie: string;
  /** Chip, botão secundário, preenchimento de stepper. */
  superficieSecundaria: string;

  /**
   * Divisória DECORATIVA (sob a barra superior, entre linhas de lista).
   * ~1,2:1 é intencional: separação sutil, não limite de componente.
   * NUNCA usar em input ou botão contornado — para isso existe `bordaControle`.
   */
  borda: string;
  /** Limite de componente interativo. Mínimo 3:1 (WCAG 1.4.11). */
  bordaControle: string;

  // --- texto ---
  texto: string;
  /** Metadado, placeholder, valor de linha. Aprovado para texto normal. */
  textoSecundario: string;
  /**
   * @deprecated Alias de `textoSecundario`. Use `textoSecundario` (texto) ou
   * `iconeDiscreto` (ícone). Não criar uso novo.
   */
  textoSuave: string;

  // --- acento ---
  /** Laranja da marca — só preenchimento. */
  acento: string;
  /**
   * Tinta sobre o laranja: rótulo do botão primário, ícone "+", letra do dia
   * selecionado. Quase-preto: branco sobre #FF5A1F dá 3,12:1 e reprova para
   * rótulo de 15 pt.
   */
  acentoTexto: string;
  /**
   * Laranja quando é TEXTO/ÍCONE sobre fundo/superfície, não preenchimento
   * ("Adicionar desafio", ação "Salvar" da barra). No tema claro precisa ser
   * mais escuro que `acento`; no escuro é o próprio `acento`.
   */
  acentoTextoPlano: string;

  // --- estados semânticos ---
  /** Preenchimento de ação destrutiva. Branco por cima passa nos dois temas. */
  perigo: string;
  /** Vermelho como texto sobre superfície/fundo (não como preenchimento). */
  perigoTexto: string;
  /** Verde do ícone de conclusão. */
  sucesso: string;

  // --- controles ---
  /** Trilho do Switch desligado. Cumpre 1.4.11 nos dois temas. */
  switchDesligado: string;
  /** Ícone sem rótulo (chevron, play). Não usar como cor de texto. */
  iconeDiscreto: string;

  /** Véu atrás de diálogos. Mesmo valor nos dois temas. */
  scrim: string;
}

const TEMA_ESCURO: Tema = {
  escuro: true,

  fundo: '#0C0C0E',
  superficie: '#1A1A1E',
  superficieSecundaria: '#222228',

  borda: '#2A2A30',
  bordaControle: '#6E6E78',

  texto: '#F4F4F6',
  textoSecundario: '#8E8E95',
  textoSuave: '#8E8E95',

  acento: '#FF5A1F',
  acentoTexto: '#0C0C0E',
  acentoTextoPlano: '#FF5A1F',

  perigo: '#DC2626',
  perigoTexto: '#EF4444',
  sucesso: '#22C55E',

  switchDesligado: '#6A6A74',
  iconeDiscreto: '#6E6E78',

  scrim: 'rgba(0, 0, 0, 0.6)',
};

const TEMA_CLARO: Tema = {
  escuro: false,

  fundo: '#F4F4F2',
  superficie: '#FFFFFF',
  superficieSecundaria: '#ECECE8',

  borda: '#E2E2DE',
  bordaControle: '#82827A',

  texto: '#111113',
  textoSecundario: '#63636C',
  textoSuave: '#63636C',

  acento: '#E54D17',
  acentoTexto: '#111113',
  acentoTextoPlano: '#C2410C',

  perigo: '#DC2626',
  perigoTexto: '#B91C1C',
  sucesso: '#15803D',

  switchDesligado: '#82827A',
  iconeDiscreto: '#70707A',

  scrim: 'rgba(0, 0, 0, 0.6)',
};

export function useTema(): Tema {
  const esquema = useColorScheme();
  return esquema === 'light' ? TEMA_CLARO : TEMA_ESCURO;
}

/** Exportado só para verificação automatizada; não usar em telas. */
export const PALETAS = { escuro: TEMA_ESCURO, claro: TEMA_CLARO } as const;
