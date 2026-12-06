/**
 * O contrato de `Tema` — **só o tipo**, sem runtime.
 *
 * Fica num arquivo próprio porque `tema.ts` importa `useColorScheme` de
 * `react-native` (não carregável por um script Node) e `temaPaletas.ts` precisa
 * dos valores no portão de contraste. Tipo não gera código: nenhuma dependência
 * de plataforma atravessa para o script.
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
