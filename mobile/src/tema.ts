import { useColorScheme } from 'react-native';
import { PALETAS, TEMA_CLARO, TEMA_ESCURO } from './temaPaletas';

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
 *
 * As PALETAS moraram neste arquivo até o portão de contraste provar que estava
 * medindo uma cópia velha delas: `scripts/verifica-contraste.mjs` redeclarava
 * os hexes à mão e nunca leu `PALETAS`, então aprovava token reprovado. Elas
 * agora vivem em `temaPaletas.ts` (dados puros, sem `react-native`), que é o
 * que o script importa. Os nomes exportados daqui não mudaram.
 */
export type { Tema } from './tiposTema';
export { PALETAS } from './temaPaletas';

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
  /** Resposta do desafio: maior que `entrada`, é o foco da tela. */
  entradaGrande: 20,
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

/**
 * Espaço — base 4. Usado nos paddings/margens dos arquivos de tela; o valor
 * sempre coincide com o literal que substituiu (nenhum pixel mudou).
 */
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

/**
 * Teto de multiplicação de fonte para os números GIGANTES (horário do alarme
 * tocando, horário do editor, input web, equação do desafio).
 *
 * A 128 pt o relógio de 64 mede 320 dp e não cabe nos 288 úteis de uma tela de
 * 320 dp — o texto transborda em vez de encolher, porque `fontSize` sozinho não
 * reflui. `maxFontSizeMultiplier: 1.4` mantém o ganho de leitura até 140% e para
 * aí; o texto de conteúdo (rótulo, dica, botão) continua crescendo sem teto.
 *
 * NUNCA usar `allowFontScaling={false}` no lugar disto: desligar a escala tira
 * a acessibilidade de quem precisa dela; limitar o topo só evita o transbordo.
 */
export const TETO_DISPLAY = 1.4;

export function useTema() {
  const esquema = useColorScheme();
  return esquema === 'light' ? TEMA_CLARO : TEMA_ESCURO;
}
