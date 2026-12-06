import { AudioSource } from 'expo-audio';

export interface SomPadrao {
  id: string;
  nome: string;
  descricao: string;
}

/**
 * Catálogo dos sons embutidos. Só metadado — o arquivo em si é resolvido sob
 * demanda por `resolverFonteAudio()`, para que importar este módulo não carregue
 * assets (harnesses de lógica pura não mockam `.wav`).
 */
export const SONS_PADRAO: SomPadrao[] = [
  {
    id: 'system_default',
    nome: 'Padrão do sistema',
    descricao: 'Toque padrão do despertador',
  },
  {
    id: 'bipe',
    nome: 'Bipe analógico',
    descricao: 'Pulso clássico de relógio digital',
  },
  {
    id: 'suave',
    nome: 'Carrilhão suave',
    descricao: 'Acorde progressivo leve',
  },
];

/**
 * Canal de notificação de cada som embutido (Android 8+).
 *
 * O som de uma notificação **é propriedade do CANAL**, não da notificação: a
 * partir do Android O o `content.sound` é ignorado (o builder nativo só chama
 * `setSound` quando `SDK_INT < O`). Como o alarme deixa escolher entre 'bipe' e
 * 'suave', um canal único tocaria sempre o mesmo som — o usuário escolheria
 * 'suave', ouviria 'bipe', e a escolha viraria mentira na primeira madrugada.
 * Daí um canal por som.
 *
 * O ID carrega o sufixo `-v2` de propósito: **depois de criado, o Android só
 * deixa mudar `name` e `description` de um canal**. O `desperta-alarmes`
 * original nasceu sem `audioAttributes` (som no volume de notificação), e
 * chamar `setNotificationChannelAsync` nele de novo **não** corrigiria o
 * aparelho de quem já rodou a versão antiga. Um ID novo força o Android a
 * criar o canal com a configuração certa.
 */
export const CANAL_DOS_SONS: Record<string, string> = {
  system_default: 'desperta-alarmes-v2-padrao',
  bipe: 'desperta-alarmes-v2-bipe',
  suave: 'desperta-alarmes-v2-suave',
};

/**
 * Nome do arquivo como ele precisa estar em `res/raw` (Android) e no bundle do
 * app (iOS) — é o que o seletor `sound` da notificação recebe.
 *
 * `SoundResolver.resolve()` procura o basename em `getIdentifier(name, "raw",
 * pkg)` e, quando **não acha**, cai para o som padrão do sistema **sem levantar
 * erro**. Um nome errado aqui não quebra nada visivelmente: o app para de tocar
 * o som escolhido e ninguém fica sabendo. O array `sounds` do plugin
 * `expo-notifications` em `app.json` é quem publica estes arquivos; a sonda
 * `scripts/verifica-som-do-alarme.cjs` confere que os dois lados (este mapa e o
 * app.json) contam a mesma história.
 */
export const ARQUIVO_DOS_SONS: Record<string, string> = {
  system_default: 'padrao.wav',
  bipe: 'bipe.wav',
  suave: 'suave.wav',
};

/**
 * Áudio personalizado (arquivo do aparelho) não pode virar som de CANAL: um
 * canal é criado uma vez e vale para sempre, e o `content://`/`file://` que o
 * seletor devolve é perecível (cache limpo, arquivo movido, app reinstalado).
 * Canal com som morto toca em silêncio e não há como corrigir depois.
 *
 * Esses alarmes usam o canal do som padrão e dependem do player em JS para o
 * som escolhido — que é justamente o caminho que o loop no disparo cobre.
 */
export const CANAL_PERSONALIZADO = CANAL_DOS_SONS.system_default;

/** Som embutido, se o id do alarme apontar para um; `null` = arquivo do aparelho. */
export function somEmbutido(audio: string): SomPadrao | null {
  return SONS_PADRAO.find((s) => s.id === audio) ?? null;
}

/** Canal de notificação a usar para o som escolhido. */
export function canalDoAudio(audio: string): string {
  const embutido = somEmbutido(audio);
  return embutido ? CANAL_DOS_SONS[embutido.id] : CANAL_PERSONALIZADO;
}

/**
 * Valor para o `sound` do CONTEÚDO da notificação. Vale de verdade só no
 * Android < 8 (onde não há canal) e no iOS, que aceita o nome do arquivo desde
 * que ele esteja no bundle (plugin `sounds`). No Android 8+ quem manda é o
 * canal — ver `CANAL_DOS_SONS`.
 *
 * Devolve `undefined` para áudio personalizado: o arquivo do aparelho não está
 * em `res/raw` nem no bundle do iOS, e mandar o `file://` cru faria o iOS
 * ignorar o som e o Android < 8 cair no padrão do sistema.
 */
export function somDoConteudo(audio: string): string | undefined {
  const embutido = somEmbutido(audio);
  return embutido ? ARQUIVO_DOS_SONS[embutido.id] : undefined;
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
  switch (id) {
    case 'system_default':
      return require('../../assets/sons/padrao.wav');
    case 'bipe':
      return require('../../assets/sons/bipe.wav');
    case 'suave':
      return require('../../assets/sons/suave.wav');
    default:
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
  return arquivoEmbutido('system_default') ?? { uri: audio };
}

export function nomeDoAudio(audio: string, audioNome?: string): string {
  const embutido = somEmbutido(audio);
  if (embutido) {
    return embutido.nome;
  }
  return audioNome?.trim() || 'Áudio personalizado';
}
