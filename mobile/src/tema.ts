import { useColorScheme } from 'react-native';

/**
 * Tema do Desperta — cores, tipografia, raio e espaço.
 *
 * A identidade visual NÃO muda: o laranja da marca é exatamente o mesmo nos dois
 * temas, a hierarquia de superfícies é a mesma, nenhum peso/escala muda. O que
 * mudou (correções da auditoria de design) foi só o que reprovava contraste:
 *
 * - a tinta sobre o laranja (branco dava 3,12:1 no escuro e 3,88:1 no claro);
 * - `textoSuave`, que era usado como cor de conteúdo e dava ~2,3:1;
 * - a borda de input (1,20:1) e o trilho do switch desligado (1,30:1);
 * - `perigo` como texto no tema claro (4,39:1).
 *
 * Todos os pares usados em tela foram medidos com a fórmula WCAG 2.x.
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
  /** Scrim de diálogo sobre a tela. */
  scrim: string;

  /**
   * Divisória DECORATIVA (sob a barra superior, entre linhas de lista).
   * 1,2:1 é intencional: separação sutil, não limite de componente.
   * NUNCA usar em input ou botão contornado — para isso existe `bordaControle`.
   */
  borda: string;
  /** Limite de componente interativo. Mínimo 3:1 (WCAG 1.4.11). */
  bordaControle: string;

  // --- texto ---
  texto: string;
  /** Metadado, placeholder, dica, valor de linha. Aprovado para texto normal. */
  textoSecundario: string;
  /**
   * @deprecated Alias de `textoSecundario`, mantido para não quebrar chamadas
   * antigas. Não criar uso novo: para texto use `textoSecundario`; para ícone
   * sem rótulo use `iconeDiscreto`.
   */
  textoSuave: string;
  /** Ícone sem rótulo (chevron, play em repouso). Não usar como cor de texto. */
  iconeDiscreto: string;

  // --- acento ---
  /** Laranja da marca — idêntico ao original. Só preenchimento. */
  acento: string;
  /** Tinta sobre o laranja (rótulo de botão primário, dia selecionado, ícone "+"). */
  acentoTexto: string;
  /** Laranja quando é TEXTO/ÍCONE sobre fundo, não preenchimento. */
  acentoTextoPlano: string;

  // --- estados semânticos ---
  /** Preenchimento de ação destrutiva (branco por cima passa nos dois temas). */
  perigo: string;
  /** Vermelho como texto sobre superfície/fundo. */
  perigoTexto: string;
  /** Verde de conclusão. */
  sucesso: string;

  // --- controles ---
  /** Trilho do Switch desligado. Mínimo 3:1 contra a superfície. */
  switchDesligado: string;
}

const TEMA_ESCURO: Tema = {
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

const TEMA_CLARO: Tema = {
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

/**
 * Escala tipográfica — nomeia o que o app já usa, para a próxima tela consultar
 * em vez de inventar um 17º tamanho. Piso de legibilidade: 11.
 */
export const tipografia = {
  display: 64, // horário do alarme tocando (peso 300)
  relogio: 56, // horário no editor (peso 300)
  numero: 44, // horário no input web (peso 300)
  horarioLista: 36, // horário na linha da lista (peso 300)
  tituloTela: 28, // título do cabeçalho (600)
  equacao: 28, // enunciado do desafio (500)
  tituloPagina: 26, // "Entrar" / "Criar conta" (600)
  valorGrande: 24, // horário no topo do desafio (300)
  subtituloSecao: 22, // prévia de equação, "Alarme desligado"
  corpoForte: 18, // título de diálogo, glifo do stepper
  entrada: 16, // TextInput
  tituloComponente: 16, // título de barra de modal (600)
  corpo: 15, // botão, rótulo de linha, ação de barra
  corpoMenor: 14, // rótulo de alarme, subtítulo de login
  apoio: 13, // rótulo de campo, metadado, erro
  micro: 12, // dica, resumo de desafio, tag
  rotuloSecao: 11, // "DESAFIOS", "SONECA" (600, letterSpacing 0.6)
} as const;

/** Raios. Pílula/círculo usa `width / 2` ou `raio.full`. */
export const raio = {
  sm: 8,
  md: 12,
  lg: 16,
  full: 999,
} as const;

/** Espaço — base 4. */
export const espaco = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

/** Piso de alvo de toque (Android 48dp / HIG 44pt / WCAG 2.5.5). */
export const ALVO = 48;

/**
 * Reflow por Dynamic Type. Acima deste fator de fonte, linhas com muito
 * conteúdo empilham em vez de apertar. Nunca desligar `allowFontScaling`.
 */
export const FATOR_REFLOW = 1.3;

export function useTema(): Tema {
  const esquema = useColorScheme();
  return esquema === 'light' ? TEMA_CLARO : TEMA_ESCURO;
}

/** Exportado para verificação automatizada de contraste; não usar em telas. */
export const PALETAS = { escuro: TEMA_ESCURO, claro: TEMA_CLARO } as const;
