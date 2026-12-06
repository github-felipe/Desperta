import { AudioSource } from 'expo-audio';

export interface SomPadrao {
  id: string;
  nome: string;
  descricao: string;
  /**
   * Arquivo em `res/raw`/bundle, ou `null` quando o som NÃO é um arquivo nosso.
   *
   * `system_alarm` é o caso `null`: quem toca é o alarme do próprio aparelho,
   * resolvido pelo SO no momento do disparo. Um nome de arquivo aqui seria
   * mentira — e a mentira custa caro: `SoundResolver.resolve()` cai no som de
   * notificação **sem erro** quando o nome não existe em `res/raw`.
   */
  arquivo: string | null;
}

/**
 * Catálogo dos sons. Só metadado — o arquivo em si é resolvido sob demanda por
 * `resolverFonteAudio()`, para que importar este módulo não carregue assets
 * (harnesses de lógica pura não mockam `.wav`).
 *
 * **`system_alarm` é o primeiro de propósito.** O app é um despertador, e até o
 * B1-C/D o item chamado "Padrão do sistema" tocava `padrao.wav` — um toque de
 * 1,2 s empacotado no APK. Quem escolhia "o som do sistema" ouvia um som nosso,
 * e o único toque que fura o modo silencioso/Foco do aparelho (o alarme dele)
 * nunca era usado.
 */
export const SONS_PADRAO: SomPadrao[] = [
  {
    id: 'system_alarm',
    nome: 'Som do sistema (alarme)',
    descricao: 'O alarme do próprio aparelho — o único que fura o silencioso',
    arquivo: null,
  },
  {
    id: 'padrao',
    nome: 'Toque do app',
    descricao: 'Toque embutido de 1,2 s, repetido até você desligar',
    arquivo: 'padrao.wav',
  },
  {
    id: 'bipe',
    nome: 'Bipe analógico',
    descricao: 'Pulso clássico de relógio digital',
    arquivo: 'bipe.wav',
  },
  {
    id: 'suave',
    nome: 'Carrilhão suave',
    descricao: 'Acorde progressivo leve',
    arquivo: 'suave.wav',
  },
];

/**
 * Canal de notificação de cada som (Android 8+).
 *
 * O som de uma notificação **é propriedade do CANAL**, não da notificação: a
 * partir do Android O o `content.sound` é ignorado (o builder nativo só chama
 * `setSound` quando `SDK_INT < O`). Como o alarme deixa escolher o som, um canal
 * único tocaria sempre o mesmo — o usuário escolheria 'suave', ouviria 'bipe', e
 * a escolha viraria mentira na primeira madrugada. Daí um canal por som.
 *
 * **O ID carrega `-v3` de propósito.** Depois de criado, o Android só deixa
 * mudar `name` e `description` de um canal: som, áudio, importância e DND ficam
 * congelados. O `-v2` nasceu quando o som ainda era só `res/raw` e sem o alarme
 * do sistema; reaproveitar o id **não** corrigiria o aparelho de quem já rodou a
 * versão antiga — e o relato de bug voltaria justamente do usuário atualizado.
 *
 * Os ids têm de ser **idênticos** aos que o módulo nativo gera
 * (`Canais.ID_SISTEMA` e `Canais.idEmbutido` no Kotlin), senão o canal que o JS
 * cria e o que o receiver procura no disparo são canais diferentes.
 */
export const CANAL_DOS_SONS: Record<string, string> = {
  system_alarm: 'desperta-alarme-sistema-v3',
  padrao: 'desperta-alarme-v3-padrao',
  bipe: 'desperta-alarme-v3-bipe',
  suave: 'desperta-alarme-v3-suave',
};

/**
 * Nome do arquivo como ele precisa estar em `res/raw` (Android) e no bundle do
 * app (iOS) — é o que o seletor `sound` da notificação recebe.
 *
 * `SoundResolver.resolve()` procura o basename em `getIdentifier(name, "raw",
 * pkg)` e, quando **não acha**, cai para o som padrão do sistema **sem levantar
 * erro**. Um nome errado aqui não quebra nada visivelmente: o app para de tocar
 * o som escolhido e ninguém fica sabendo. O array `sounds` do plugin
 * `expo-notifications` em `app.json` é quem publica estes arquivos.
 *
 * `system_alarm` **não aparece aqui** — e isso é o requisito, não um esquecimento:
 * ele não tem arquivo, tem a URI simbólica do alarme do aparelho.
 */
export const ARQUIVO_DOS_SONS: Record<string, string> = {
  padrao: 'padrao.wav',
  bipe: 'bipe.wav',
  suave: 'suave.wav',
};

/**
 * Ids antigos que continuam válidos no banco e no servidor.
 *
 * `system_default` era o id do item "Padrão do sistema", que tocava
 * `padrao.wav`. Ele **não pode sumir**: alarmes já gravados (servidor e
 * `AsyncStorage`) carregam esse literal, e um id desconhecido cai no canal
 * personalizado — som errado, sem erro.
 *
 * Some com a mentira e fica com o id: `system_default` passa a significar o
 * alarme do aparelho, que é o que o rótulo sempre prometeu.
 */
const ALIAS_DE_SONS: Record<string, string> = {
  system_default: 'system_alarm',
};

/** Normaliza id de som legado para o canônico; desconhecido passa como está. */
export function normalizarAudio(audio: string): string {
  return ALIAS_DE_SONS[audio] ?? audio;
}

/**
 * Áudio personalizado (arquivo do aparelho) não pode virar som de CANAL: um
 * canal é criado uma vez e vale para sempre, e o `content://`/`file://` que o
 * seletor devolve é perecível (cache limpo, arquivo movido, app reinstalado).
 * Canal com som morto toca em silêncio e não há como corrigir depois.
 *
 * Esses alarmes usam o canal do toque embutido e dependem do player (o serviço
 * nativo no disparo, o `expo-audio` na soneca).
 */
export const CANAL_PERSONALIZADO = CANAL_DOS_SONS.padrao;

/** O canal do som de alarme do aparelho — o que o módulo nativo cria. */
export const CANAL_DO_SISTEMA = CANAL_DOS_SONS.system_alarm;

/** Som do catálogo, se o id do alarme apontar para um; `null` = arquivo do aparelho. */
export function somEmbutido(audio: string): SomPadrao | null {
  const canonico = normalizarAudio(audio);
  return SONS_PADRAO.find((s) => s.id === canonico) ?? null;
}

/** Canal de notificação a usar para o som escolhido. */
export function canalDoAudio(audio: string): string {
  const som = somEmbutido(audio);
  return som ? CANAL_DOS_SONS[som.id] : CANAL_PERSONALIZADO;
}

/**
 * Valor para o `sound` do CONTEÚDO da notificação. Vale de verdade só no
 * Android < 8 (onde não há canal) e no iOS, que aceita o nome do arquivo desde
 * que ele esteja no bundle (plugin `sounds`). No Android 8+ quem manda é o
 * canal — ver `CANAL_DOS_SONS`.
 *
 * Devolve `undefined` para `system_alarm` (não há arquivo nosso: é o alarme do
 * aparelho) e para áudio personalizado (o `file://` cru faria o iOS ignorar o
 * som e o Android < 8 cair no padrão).
 */
export function somDoConteudo(audio: string): string | undefined {
  const som = somEmbutido(audio);
  if (!som || !som.arquivo) {
    return undefined;
  }
  return ARQUIVO_DOS_SONS[som.id] ?? som.arquivo;
}

/**
 * Valor do `sound` no **iOS**, onde não existe URI de alarme do sistema.
 *
 * No iOS ≤ 25 o toque precisa estar no bundle, então `system_alarm` cai no toque
 * do app — e a limitação (≤ 30 s, sem furar o silencioso) é honesta e
 * documentada. No iOS 26+ quem toca é o `AlarmKit`, e este valor não é usado.
 */
export function somDoConteudoIOS(audio: string): string | undefined {
  const som = somEmbutido(audio);
  if (!som) {
    return undefined;
  }
  return ARQUIVO_DOS_SONS[som.id] ?? ARQUIVO_DOS_SONS.padrao;
}

/**
 * Arquivo embutido, resolvido sob demanda.
 *
 * Os `require` ficam dentro da função (e não no topo do módulo) e são estáticos
 * — estáticos porque o Metro precisa ver o literal para empacotar o asset;
 * dentro da função porque importar este módulo num harness de lógica pura não
 * deve exigir um mock de `.wav`.
 */
function arquivoEmbutido(id: string): AudioSource | null {
  switch (normalizarAudio(id)) {
    case 'padrao':
      return require('../../assets/sons/padrao.wav');
    case 'bipe':
      return require('../../assets/sons/bipe.wav');
    case 'suave':
      return require('../../assets/sons/suave.wav');
    default:
      // `system_alarm` não tem arquivo: no Android quem toca é o SO; no iOS ≤ 25
      // o conteúdo usa `padrao.wav` (ver `somDoConteudoIOS`).
      return null;
  }
}

export function resolverFonteAudio(audio: string): AudioSource {
  const embutido = arquivoEmbutido(audio);
  if (embutido) {
    return embutido;
  }
  if (audio.startsWith('file://') || audio.startsWith('content://') || audio.startsWith('http')) {
    return { uri: audio };
  }
  return arquivoEmbutido('padrao') ?? { uri: audio };
}

export function nomeDoAudio(audio: string, audioNome?: string): string {
  const embutido = somEmbutido(audio);
  if (embutido) {
    return embutido.nome;
  }
  return audioNome?.trim() || 'Áudio personalizado';
}
