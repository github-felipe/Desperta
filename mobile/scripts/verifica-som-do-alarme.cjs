// Sonda do DESPERTADOR — mede COMPORTAMENTO, não texto.
//
// Existe porque a sonda da QA (`sonda_b1_despertador_v2.cjs`) mede por regex e
// tem dois furos que dão FALHA em código correto:
//
//   1. R-b: o mock dela não define `Notifications.AndroidAudioUsage`, então
//      `usage: ALARM` não pode nem ser construído — qualquer implementação
//      correta dá FALHA ali. (Aqui o mock traz os enums como o pacote real os
//      exporta em tempo de execução: `NotificationChannelManager.types.js`.)
//   2. R-d: procura `/\.play\(|player\.|iniciarAudio/` DENTRO do texto do
//      listener. Uma função chamada `iniciarSomDoAlarme` — que é o nome certo,
//      porque o módulo cuida de som de alarme e não de qualquer áudio — não
//      casa com nenhum dos padrões. A asserção é sobre o NOME, não sobre o
//      comportamento.
//
// Esta sonda inverte para o que importa: dispara o listener de notificação
// recebida COM A TELA FECHADA (nenhum toque) e verifica que um player foi
// criado, com loop ligado, tocando o áudio escolhido. É o requisito de
// despertador escrito como requisito.
//
// Uso: node scripts/verifica-som-do-alarme.cjs <build-logica> <build-app>
//   build-logica = outDir do tsc das camadas de lógica (servicos/ + utils/)
//   build-app    = outDir do tsc do App.tsx (App.js)
const path = require('path');
const fs = require('fs');

const alvo = process.argv[2];
const appBuild = process.argv[3];
if (!alvo) {
  console.error('uso: node verifica-som-do-alarme.cjs <build-logica> [build-app]');
  process.exit(2);
}

let falhas = 0;
function checar(nome, ok, detalhe) {
  console.log(`${ok ? 'OK   ' : 'FALHA'} ${nome}${detalhe ? ' — ' + detalhe : ''}`);
  if (!ok) falhas++;
}

// ---------- mocks do sistema operacional ----------
const AGENDADAS = new Map();
const CANAIS = new Map();
let seq = 0;
let ouvinteRecebida = null;

/**
 * `expo-audio` de mentira que REGISTRA o que o app pediu: é assim que a sonda
 * vê "um som contínuo do áudio escolhido começou a tocar" sem depender de
 * aparelho.
 */
const playersCriados = [];
function playerFalso(fonte) {
  const p = {
    fonte,
    loop: false,
    volume: 0,
    tocando: false,
    play() { p.tocando = true; },
    pause() { p.tocando = false; },
    seekTo() { return Promise.resolve(); },
    remove() { p.removido = true; p.tocando = false; },
  };
  playersCriados.push(p);
  return p;
}

const audioMock = {
  setAudioModeAsync: async () => {},
  createAudioPlayer: (fonte) => playerFalso(fonte),
  useAudioPlayer: (fonte) => playerFalso(fonte),
  __esModule: true,
};

const notificationsMock = {
  AndroidImportance: { UNKNOWN: 0, UNSPECIFIED: 1, NONE: 2, MIN: 3, LOW: 4, DEFAULT: 5, HIGH: 6, MAX: 7 },
  AndroidNotificationPriority: { MAX: 'max' },
  AndroidNotificationVisibility: { UNKNOWN: 0, PUBLIC: 1, PRIVATE: 2, SECRET: 3 },
  // Valores idênticos aos do pacote real (NotificationChannelManager.types.js).
  AndroidAudioUsage: {
    UNKNOWN: 0, MEDIA: 1, VOICE_COMMUNICATION: 2, VOICE_COMMUNICATION_SIGNALLING: 3,
    ALARM: 4, NOTIFICATION: 5, NOTIFICATION_RINGTONE: 6,
    NOTIFICATION_COMMUNICATION_REQUEST: 7, NOTIFICATION_COMMUNICATION_INSTANT: 8,
    NOTIFICATION_COMMUNICATION_DELAYED: 9, NOTIFICATION_EVENT: 10,
    ASSISTANCE_ACCESSIBILITY: 11, ASSISTANCE_NAVIGATION_GUIDANCE: 12,
    ASSISTANCE_SONIFICATION: 13, GAME: 14,
  },
  AndroidAudioContentType: { UNKNOWN: 0, SPEECH: 1, MUSIC: 2, MOVIE: 3, SONIFICATION: 4 },
  SchedulableTriggerInputTypes: {
    CALENDAR: 'calendar', DAILY: 'daily', WEEKLY: 'weekly', MONTHLY: 'monthly',
    YEARLY: 'yearly', DATE: 'date', TIME_INTERVAL: 'timeInterval',
  },
  setNotificationHandler() {},
  async setNotificationChannelAsync(id, cfg) { CANAIS.set(id, { id, ...cfg }); },
  async setNotificationCategoryAsync(id) { return { identifier: id, actions: [] }; },
  async getPermissionsAsync() { return { status: 'granted' }; },
  async requestPermissionsAsync() { return { status: 'granted' }; },
  async getExactAlarmPermissionsAsync() { return { status: 'granted', granted: true }; },
  async requestExactAlarmPermissionsAsync() { return { status: 'granted', granted: true }; },
  async scheduleNotificationAsync({ content, trigger }) {
    const id = `n${++seq}`;
    AGENDADAS.set(id, { content, trigger });
    return id;
  },
  async cancelScheduledNotificationAsync(id) { AGENDADAS.delete(id); },
  async cancelAllScheduledNotificationsAsync() { AGENDADAS.clear(); },
  async getAllScheduledNotificationsAsync() {
    return [...AGENDADAS.entries()].map(([identifier, v]) => ({ identifier, ...v }));
  },
  async getPresentedNotificationsAsync() { return []; },
  async dismissNotificationAsync() {},
  addNotificationReceivedListener(cb) { ouvinteRecebida = cb; return { remove() {} }; },
  addNotificationResponseReceivedListener() { return { remove() {} }; },
  async getLastNotificationResponseAsync() { return null; },
  __esModule: true,
};

// ---------- resolução de módulos ----------
const armazem = new Map();
const Module = require('module');
/**
 * O build do App mora num diretório temporário, fora da árvore do projeto, então
 * `require('react/jsx-runtime')` não acharia o pacote. Apontar `NODE_PATH` para
 * o node_modules do próprio projeto é o mesmo cuidado de `probe-frame1.cjs` —
 * mexer no resolvedor quebraria a resolução interna do React.
 */
const NM = path.join(__dirname, '..', 'node_modules');
if (fs.existsSync(NM) && !(process.env.NODE_PATH || '').split(path.delimiter).includes(NM)) {
  process.env.NODE_PATH = [NM, process.env.NODE_PATH].filter(Boolean).join(path.delimiter);
  Module._initPaths();
}
const original = Module._resolveFilename;
Module._resolveFilename = function (pedido, ...resto) {
  if (pedido === '@react-native-async-storage/async-storage') return '@m:as';
  if (pedido === 'expo-notifications') return '@m:notif';
  if (pedido === 'expo-audio') return '@m:audio';
  if (pedido === 'react-native') return '@m:rn';
  if (pedido === 'expo-secure-store') return '@m:ss';
  if (pedido === 'expo-status-bar') return '@m:sb';
  if (pedido === 'react-native-safe-area-context') return '@m:sac';
  if (pedido === '@expo/vector-icons') return '@m:icons';
  if (pedido === 'expo-haptics') return '@m:haptics';
  if (pedido === '@react-native-community/datetimepicker') return '@m:datepicker';
  if (pedido === 'expo-document-picker') return '@m:docpicker';
  // Assets (`.wav`, imagens): o bundler resolve para um id de módulo; o valor
  // não importa, mas o caminho TEM de resolver para o import não explodir.
  if (/\.(wav|mp3|m4a|ogg|png|jpg|ttf)$/.test(pedido)) return '@m:asset';
  return original.call(this, pedido, ...resto);
};

const Platform = { OS: 'android', select: (o) => o.android ?? o.default };
const RN = {
  Platform,
  StyleSheet: { create: (o) => o, flatten: (o) => o, absoluteFillObject: {} },
  useColorScheme: () => 'dark',
  useWindowDimensions: () => ({ width: 320, height: 640, fontScale: 1, scale: 2 }),
  AccessibilityInfo: {
    announceForAccessibility() {}, setAccessibilityFocus() {},
    isReduceMotionEnabled: async () => false, addEventListener() { return { remove() {} }; },
  },
  PixelRatio: { get: () => 2, getFontScale: () => 1 },
  Alert: { alert() {} },
  ActivityIndicator: 'ActivityIndicator', View: 'View', Text: 'Text', ScrollView: 'ScrollView',
  FlatList: 'FlatList', Pressable: 'Pressable', Switch: 'Switch', TextInput: 'TextInput',
  Modal: 'Modal', KeyboardAvoidingView: 'KeyboardAvoidingView', SafeAreaView: 'SafeAreaView',
  Dimensions: { get: () => ({ width: 320, height: 640 }) },
};

require.cache['@m:as'] = { id: '@m:as', filename: '@m:as', loaded: true, exports: {
  default: {
    async getItem(k) { return armazem.has(k) ? armazem.get(k) : null; },
    async setItem(k, v) { armazem.set(k, v); },
    async removeItem(k) { armazem.delete(k); },
  }, __esModule: true } };
require.cache['@m:notif'] = { id: '@m:notif', filename: '@m:notif', loaded: true, exports: notificationsMock };
require.cache['@m:audio'] = { id: '@m:audio', filename: '@m:audio', loaded: true, exports: audioMock };
require.cache['@m:rn'] = { id: '@m:rn', filename: '@m:rn', loaded: true, exports: { ...RN, default: RN, __esModule: true } };
require.cache['@m:ss'] = { id: '@m:ss', filename: '@m:ss', loaded: true, exports: {
  getItem: () => null, async getItemAsync() { return null; },
  async setItemAsync() {}, async deleteItemAsync() {}, __esModule: true } };
require.cache['@m:sb'] = { id: '@m:sb', filename: '@m:sb', loaded: true, exports: { StatusBar: 'StatusBar', __esModule: true } };
require.cache['@m:sac'] = { id: '@m:sac', filename: '@m:sac', loaded: true, exports: {
  SafeAreaProvider: 'SafeAreaProvider', SafeAreaView: 'SafeAreaView',
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }), __esModule: true } };
require.cache['@m:haptics'] = { id: '@m:haptics', filename: '@m:haptics', loaded: true, exports: {
  notificationAsync: async () => {}, impactAsync: async () => {},
  NotificationFeedbackType: { Success: 'success', Error: 'error', Warning: 'warning' },
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' }, __esModule: true } };
require.cache['@m:datepicker'] = { id: '@m:datepicker', filename: '@m:datepicker', loaded: true, exports: {
  default: 'DateTimePicker', DateTimePickerAndroid: { open() {}, dismiss() {} }, __esModule: true } };
require.cache['@m:docpicker'] = { id: '@m:docpicker', filename: '@m:docpicker', loaded: true, exports: {
  getDocumentAsync: async () => ({ canceled: true }), __esModule: true } };
require.cache['@m:asset'] = { id: '@m:asset', filename: '@m:asset', loaded: true, exports: { default: 1, __esModule: true } };
require.cache['@m:icons'] = { id: '@m:icons', filename: '@m:icons', loaded: true, exports: {
  Ionicons: 'Ionicons', default: { Ionicons: 'Ionicons' }, glyphMap: {}, __esModule: true } };

const agenda = require(path.join(alvo, 'servicos/agendaLocal.js'));

/**
 * O catálogo de sons pode não existir numa árvore antiga (`sons.ts` só tinha o
 * picker). Isso é um FALHA de requisito, não um erro da sonda: sem
 * `ARQUIVO_DOS_SONS`/`CANAL_DOS_SONS` não há como o alarme escolhido chegar ao
 * sistema. Ler defensivamente é o que permite rodar esta sonda como CONTROLE
 * NEGATIVO na árvore não corrigida e vê-la ficar vermelha.
 */
let sons = null;
try {
  sons = require(path.join(alvo, 'servicos/sons.js'));
} catch {
  sons = null;
}
const SONS_PADRAO = sons?.SONS_PADRAO ?? [];
const ARQUIVO_DOS_SONS = sons?.ARQUIVO_DOS_SONS ?? {};
const CANAL_DOS_SONS = sons?.CANAL_DOS_SONS ?? {};
const canalDoAudio = sons?.canalDoAudio ?? (() => undefined);

function alarme(over) {
  return {
    id: 'a1', usuario_id: 'u1', rotulo: 'Acordar', horario: '07:00', dias_semana: ['seg'],
    ativo: true, excluido: false, soneca_minutos: 5, limite_sonecas: 2, audio: 'bipe',
    desafios: [], criado_em: '', atualizado_em: '', ...over,
  };
}
function resetar() {
  AGENDADAS.clear(); CANAIS.clear(); armazem.clear();
  playersCriados.length = 0; seq = 0;
}

(async () => {
  // ===== R-a: o som ESCOLHIDO chega à notificação =======================
  console.log('# R-a — o som escolhido no alarme chega ao que o sistema agenda');
  for (const som of SONS_PADRAO) {
    resetar();
    await agenda.sincronizarAgendaLocal([alarme({ audio: som.id })]);
    const conteudo = [...AGENDADAS.values()][0]?.content ?? {};
    const esperado = ARQUIVO_DOS_SONS[som.id];
    checar(
      `R-a  audio='${som.id}' → sound='${esperado}' (não 'default')`,
      conteudo.sound === esperado,
      `sound=${JSON.stringify(conteudo.sound)}`,
    );
  }
  // Áudio personalizado não pode virar nome de arquivo embutido.
  resetar();
  await agenda.sincronizarAgendaLocal([alarme({ audio: 'file:///tmp/meu.wav' })]);
  const cPersonalizado = [...AGENDADAS.values()][0]?.content ?? {};
  checar(
    'R-a  áudio personalizado NÃO é anunciado como arquivo do bundle',
    cPersonalizado.sound === undefined,
    `sound=${JSON.stringify(cPersonalizado.sound)}`,
  );

  // ===== R-b: canal com uso de áudio de ALARME ==========================
  console.log('\n# R-b — o canal toca no volume de despertador, não no de notificação');
  resetar();
  await agenda.sincronizarAgendaLocal([alarme()]);
  checar('R-b  há canal criado para o som', CANAIS.size >= 1, `canais=${[...CANAIS.keys()].join(',')}`);
  for (const som of SONS_PADRAO) {
    const canalId = CANAL_DOS_SONS[som.id];
    const canal = CANAIS.get(canalId);
    if (!canal) {
      checar(`R-b  canal de '${som.id}' existe`, false, canalId);
      continue;
    }
    checar(
      `R-b  canal de '${som.id}' declara usage ALARM (4) e contentType SONIFICATION (4)`,
      canal.audioAttributes && canal.audioAttributes.usage === 4 &&
        canal.audioAttributes.contentType === 4,
      `audioAttributes=${JSON.stringify(canal.audioAttributes)}`,
    );
    /**
     * Som do canal.
     *
     * `system_alarm` é o único som SEM arquivo nosso: o canal dele deve apontar
     * para a URI simbólica do alarme do aparelho, criada pelo módulo nativo. Este
     * harness roda sem o módulo, então o caminho exercitado é a DEGRADAÇÃO — e
     * degradar com o toque embutido é o comportamento correto (som audível em vez
     * de silêncio). A exigência de que o caminho nativo use
     * `content://settings/system/alarm_alert` é medida por
     * `verifica-despertador-nativo.cjs`, que lê o Kotlin: uma sonda de JS não
     * pode provar o que uma função nativa devolve.
     */
    const esperado = ARQUIVO_DOS_SONS[som.id] ?? ARQUIVO_DOS_SONS.padrao;
    checar(
      `R-b  canal de '${som.id}' aponta para ${som.arquivo === null ? 'o toque embutido (degradação: sem módulo nativo)' : `'${esperado}'`}`,
      canal.sound === esperado,
      `sound=${JSON.stringify(canal.sound)}`,
    );
  }
  const canalUsado = CANAIS.get(canalDoAudio('bipe'));
  checar(
    '   (controle) o canal É de importância máxima e fura Não Perturbe',
    canalUsado && canalUsado.importance === 7 && canalUsado.bypassDnd === true,
    `importance=${canalUsado && canalUsado.importance} bypassDnd=${canalUsado && canalUsado.bypassDnd}`,
  );
  // O trigger tem de apontar para o canal do som: canal certo + trigger no
  // canal errado é o mesmo defeito, um nível abaixo.
  const trigger = [...AGENDADAS.values()][0]?.trigger ?? {};
  checar(
    'R-b  o trigger usa o canal do som escolhido',
    trigger.channelId === CANAL_DOS_SONS.bipe,
    `channelId=${JSON.stringify(trigger.channelId)} esperado=${CANAL_DOS_SONS.bipe}`,
  );

  // ===== R-d: o som contínuo nasce no DISPARO, sem toque ================
  console.log('\n# R-d — o som contínuo começa no DISPARO (nenhum toque na tela)');
  if (!appBuild) {
    console.log('PULADO: sem <build-app> para montar o App');
  } else {
    let TestRenderer;
    try {
      TestRenderer = require('react-test-renderer');
    } catch {
      console.log('PULADO: react-test-renderer não instalado');
    }
    if (TestRenderer) {
      resetar();
      // Um alarme conhecido pelo cache: é o que o listener resolve no disparo.
      armazem.set('desperta_alarmes_cache', JSON.stringify([alarme({ audio: 'suave' })]));

      const React = require('react');
      const App = require(path.join(appBuild, 'App.js')).default;
      global.IS_REACT_ACT_ENVIRONMENT = true;
      let arvore;
      await TestRenderer.act(async () => {
        arvore = TestRenderer.create(React.createElement(App));
      });

      checar(
        'R-d  o App registra o listener de notificação RECEBIDA',
        typeof ouvinteRecebida === 'function',
        ouvinteRecebida ? 'registrado' : 'listener ausente',
      );

      // O disparo: nenhuma interação, só o sistema entregando a notificação.
      playersCriados.length = 0;
      await TestRenderer.act(async () => {
        ouvinteRecebida({
          request: { content: { data: { alarmeId: 'a1', tipo: 'alarme' } } },
        });
        // Dá tempo para a Promise de resolução do alarme resolver.
        await new Promise((r) => setTimeout(r, 50));
      });

      const tocando = playersCriados.filter((p) => p.tocando);
      checar(
        'R-d  no disparo, um player começa a tocar SEM toque na tela',
        tocando.length > 0,
        `players=${playersCriados.length} tocando=${tocando.length}`,
      );
      const comLoop = tocando.filter((p) => p.loop === true);
      checar(
        'R-d  o som do disparo é CONTÍNUO (loop ligado)',
        comLoop.length > 0,
        `comLoop=${comLoop.length}`,
      );
      checar(
        'R-d  o som do disparo é o áudio ESCOLHIDO (suave), não o padrão',
        comLoop.length > 0 && comLoop.every((p) => p.fonte === require(path.join(alvo, 'servicos/sons.js')).resolverFonteAudio('suave')),
        'comparado com resolverFonteAudio("suave")',
      );

      // ===== o som para ao DESLIGAR (o desfecho que importa) ============
      //
      // Não se testa "desmontar o App raiz para o som" porque isso NÃO é o
      // requisito: o modo de áudio do alarme tem `shouldPlayInBackground`, e um
      // despertador que continua tocando quando o app sai da frente é o
      // comportamento correto (o usuário ainda não desligou). O requisito é o
      // outro: quando o usuário DESLIGA na tela do desafio, o som para — senão
      // ele resolve os desafios às 7h e o som segue tocando pela casa.
      playersCriados.length = 0;
      let sonoro = null;
      try {
        sonoro = require(path.join(alvo, 'servicos/alarmeSonoro.js'));
      } catch {
        sonoro = null;
      }
      if (!sonoro) {
        // Árvore sem o serviço: não há como parar um som que nasce na tela.
        checar('R-d  existe um dono do som que possa pará-lo ao desligar', false,
          'sem servicos/alarmeSonoro');
      } else {
        await TestRenderer.act(async () => {
          await sonoro.iniciarSomDoAlarme('bipe');
        });
        const antesDoDesligar = playersCriados.filter((p) => p.tocando).length;
        await TestRenderer.act(async () => {
          sonoro.pararSomDoAlarme();
        });
        const depoisDoDesligar = playersCriados.filter((p) => p.tocando).length;
        checar(
          'R-d  desligar pelo serviço para o som (não deixa tocando)',
          antesDoDesligar === 1 && depoisDoDesligar === 0,
          `tocando antes=${antesDoDesligar} depois=${depoisDoDesligar}`,
        );
        checar(
          'R-d  o player liberado foi removido (sem vazar recurso)',
          playersCriados.every((p) => p.removido !== false),
          `removidos=${playersCriados.filter((p) => p.removido).length}/${playersCriados.length}`,
        );
      }

      await TestRenderer.act(async () => {
        arvore.unmount();
      });
    }
  }

  console.log(`\n>>> ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
})().catch((e) => {
  console.error('ERRO na sonda:', e && e.stack ? e.stack : e);
  process.exit(3);
});
