// Prova o critério do card F12 (design-aceite-final.md §6, C0.3/6.3):
// **o convidado não vê `ActivityIndicator` no PRIMEIRO frame**.
//
// A sonda da QA conta spinners dentro de `act(async … await flush())` — o que
// drena a microtask do `lerSessao()` antes de medir e por isso dá 0 em qualquer
// versão. O defeito está no commit SÍNCRONO, antes do await resolver: aqui o
// render é `create(<App />)` sem flush e sem await, e a árvore é inspecionada
// nesse instante.
//
// Roda sobre o App compilado (npx tsc App.tsx). NÃO edita o projeto.
//
// Uso: node probe_frame1.js <dir-do-build>
const path = require('path');

const alvo = process.argv[2];
if (!alvo) {
  console.error('uso: node probe_frame1.js <dir-do-build>');
  process.exit(2);
}

// ---------- a sessão salva é o único estado que muda entre os dois casos ----
let SEGREDO = null; // null = convidado (nenhum token no SecureStore)
const AGENDADAS = new Map();

const AsyncStorage = {
  async getItem() { return null; },
  async setItem() {},
  async removeItem() {},
  async multiGet() { return []; },
};

const Notifications = {
  AndroidImportance: { MAX: 'max' },
  AndroidNotificationPriority: { MAX: 'max' },
  AndroidNotificationVisibility: { PUBLIC: 'public' },
  // Enums de áudio do canal (tempo de execução no pacote real).
  AndroidAudioUsage: { UNKNOWN: 0, MEDIA: 1, ALARM: 4, NOTIFICATION: 5 },
  AndroidAudioContentType: { UNKNOWN: 0, SONIFICATION: 4 },
  SchedulableTriggerInputTypes: {
    CALENDAR: 'calendar', DAILY: 'daily', WEEKLY: 'weekly', MONTHLY: 'monthly',
    YEARLY: 'yearly', DATE: 'date', TIME_INTERVAL: 'timeInterval',
  },
  setNotificationHandler() {},
  async setNotificationChannelAsync() {},
  // Categoria de alarme: registrada no boot do App (ações Soneca/Desligar).
  async setNotificationCategoryAsync() { return { identifier: 'x', actions: [] }; },
  async getPermissionsAsync() { return { status: 'granted' }; },
  async requestPermissionsAsync() { return { status: 'granted' }; },
  async getExactAlarmPermissionsAsync() { return { status: 'granted', granted: true }; },
  async requestExactAlarmPermissionsAsync() { return { status: 'granted', granted: true }; },
  async scheduleNotificationAsync({ content, trigger }) {
    const id = `n${AGENDADAS.size + 1}`;
    AGENDADAS.set(id, { content, trigger });
    return id;
  },
  async cancelScheduledNotificationAsync(id) { AGENDADAS.delete(id); },
  async cancelAllScheduledNotificationsAsync() { AGENDADAS.clear(); },
  async getAllScheduledNotificationsAsync() {
    return [...AGENDADAS.entries()].map(([identifier, v]) => ({ identifier, content: v.content, trigger: v.trigger }));
  },
  async getPresentedNotificationsAsync() { return []; },
  async dismissNotificationAsync() {},
  addNotificationReceivedListener() { return { remove() {} }; },
  addNotificationResponseReceivedListener() { return { remove() {} }; },
  async getLastNotificationResponseAsync() { return null; },
};

/**
 * `react-native` de mentira: só o suficiente para o App montar. `useColorScheme`
 * devolve 'dark' (tema escuro real, sem precisar de hook de plataforma).
 */
const RN = {
  Platform: { OS: 'ios', select: (o) => o.ios ?? o.default },
  StyleSheet: { create: (o) => o, flatten: (o) => o, absoluteFillObject: {} },
  useColorScheme: () => 'dark',
  useWindowDimensions: () => ({ width: 320, height: 640, fontScale: 1, scale: 2 }),
  AccessibilityInfo: {
    announceForAccessibility() {},
    setAccessibilityFocus() {},
    isReduceMotionEnabled: async () => false,
    addEventListener() { return { remove() {} }; },
  },
  PixelRatio: { get: () => 2, getFontScale: () => 1 },
  Alert: { alert() {} },
  ActivityIndicator: 'ActivityIndicator',
  View: 'View',
  Text: 'Text',
  ScrollView: 'ScrollView',
  FlatList: 'FlatList',
  Pressable: 'Pressable',
  Switch: 'Switch',
  TextInput: 'TextInput',
  Modal: 'Modal',
  KeyboardAvoidingView: 'KeyboardAvoidingView',
  SafeAreaView: 'SafeAreaView',
  Dimensions: { get: () => ({ width: 320, height: 640 }) },
};

const Module = require('module');
const original = Module._resolveFilename;
/**
 * node_modules do app — o build da sonda mora em tmp, fora da árvore, então
 * `require('react')` de dentro dele não acharia o pacote. Em vez de mexer no
 * resolvedor de módulos (que quebra a resolução interna do React), apontamos
 * `NODE_PATH` para cá antes de carregar o App.
 */
const NM = path.join(__dirname, '..', 'node_modules');
if (!(process.env.NODE_PATH || '').split(path.delimiter).includes(NM)) {
  process.env.NODE_PATH = [NM, process.env.NODE_PATH].filter(Boolean).join(path.delimiter);
  Module._initPaths();
}
Module._resolveFilename = function (pedido, ...resto) {
  if (pedido === '@react-native-async-storage/async-storage') return '@m:as';
  if (pedido === 'expo-notifications') return '@m:notif';
  if (pedido === 'react-native') return '@m:rn';
  if (pedido === 'expo-secure-store') return '@m:ss';
  if (pedido === 'expo-status-bar') return '@m:sb';
  if (pedido === 'react-native-safe-area-context') return '@m:sac';
  // Ícones: o font/asset real não importa para contar spinner nem ler texto.
  if (pedido === '@expo/vector-icons') return '@m:icons';
  if (pedido === 'expo-audio') return '@m:audio';
  if (pedido === 'expo-haptics') return '@m:haptics';
  if (pedido === '@react-native-community/datetimepicker') return '@m:datepicker';
  if (pedido === 'expo-document-picker') return '@m:docpicker';
  // Assets de áudio: o bundler resolve `.wav` para um número de módulo. Aqui
  // basta um stub — nenhuma asserção depende do som.
  if (/\.(wav|mp3|m4a|ogg|png|jpg|ttf)$/.test(pedido)) return '@m:asset';
  return original.call(this, pedido, ...resto);
};
require.cache['@m:as'] = { id: '@m:as', filename: '@m:as', loaded: true, exports: { default: AsyncStorage, __esModule: true } };
require.cache['@m:notif'] = { id: '@m:notif', filename: '@m:notif', loaded: true, exports: { ...Notifications, __esModule: true } };
require.cache['@m:rn'] = { id: '@m:rn', filename: '@m:rn', loaded: true, exports: { ...RN, __esModule: true, default: RN } };
require.cache['@m:ss'] = {
  id: '@m:ss', filename: '@m:ss', loaded: true,
  exports: {
    // SÍNCRONO e honesto: é o mesmo valor que o assíncrono devolveria.
    getItem: () => SEGREDO,
    async getItemAsync() { await new Promise((r) => setTimeout(r, 20)); return SEGREDO; },
    async setItemAsync() {},
    async deleteItemAsync() {},
  },
};
require.cache['@m:sb'] = { id: '@m:sb', filename: '@m:sb', loaded: true, exports: { StatusBar: 'StatusBar', __esModule: true } };
require.cache['@m:sac'] = {
  id: '@m:sac', filename: '@m:sac', loaded: true,
  exports: {
    SafeAreaProvider: 'SafeAreaProvider',
    SafeAreaView: 'SafeAreaView',
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
    __esModule: true,
  },
};

/**
 * `Ionicons` é `React.forwardRef` para um host primitivo: o componente de ícone
 * entra na árvore (para o React poder montar) mas não desenha texto nem
 * spinner, então não afeta nenhuma asserção.
 */
function iconeFake() {
  const React = require('react');
  const Icone = React.forwardRef((props, ref) =>
    React.createElement('Ionicons', { ...props, ref }));
  Icone.displayName = 'Ionicons';
  const mapa = new Proxy({}, { get: () => 'help-circle-outline' });
  return { __esModule: true, default: { Ionicons: Icone }, Ionicons: Icone, glyphMap: mapa };
}
require.cache['@m:icons'] = { id: '@m:icons', filename: '@m:icons', loaded: true, exports: iconeFake() };
require.cache['@m:audio'] = {
  id: '@m:audio', filename: '@m:audio', loaded: true,
  exports: {
    setAudioModeAsync: async () => {},
    useAudioPlayer: () => ({ play() {}, pause() {}, seekTo() {}, remove() {}, loop: false, volume: 1 }),
    // Player imperativo: o som do disparo nasce em `servicos/alarmeSonoro`,
    // fora de componente, então não há hook para ele.
    createAudioPlayer: () => ({ play() {}, pause() {}, seekTo() {}, remove() {}, loop: false, volume: 1 }),
    __esModule: true,
  },
};
require.cache['@m:haptics'] = {
  id: '@m:haptics', filename: '@m:haptics', loaded: true,
  exports: {
    notificationAsync: async () => {},
    impactAsync: async () => {},
    NotificationFeedbackType: { Success: 'success', Error: 'error', Warning: 'warning' },
    ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' },
    __esModule: true,
  },
};
require.cache['@m:datepicker'] = {
  id: '@m:datepicker', filename: '@m:datepicker', loaded: true,
  exports: {
    __esModule: true,
    default: ReactDateTimePicker(),
    DateTimePickerAndroid: { open() {}, dismiss() {} },
  },
};
function ReactDateTimePicker() {
  const React = require('react');
  return React.forwardRef((props, ref) => React.createElement('DateTimePicker', { ...props, ref }));
}
require.cache['@m:docpicker'] = {
  id: '@m:docpicker', filename: '@m:docpicker', loaded: true,
  exports: { getDocumentAsync: async () => ({ canceled: true }), __esModule: true },
};
require.cache['@m:asset'] = { id: '@m:asset', filename: '@m:asset', loaded: true, exports: { default: 1, __esModule: true } };

let falhas = 0;
function checar(nome, ok, detalhe) {
  console.log(`${ok ? 'OK   ' : 'FALHA'} ${nome}${detalhe ? ' — ' + detalhe : ''}`);
  if (!ok) falhas++;
}

/** Conta `ActivityIndicator` na árvore serializada do test renderer. */
function contarSpinners(arvore) {
  let n = 0;
  const visitar = (no) => {
    if (!no || typeof no !== 'object') return;
    if (no.type === 'ActivityIndicator') n++;
    const filhos = no.children || [];
    for (const f of filhos) visitar(f);
    if (no.rendered) visitar(no.rendered);
    if (no.instance) visitar(no.instance);
  };
  visitar(arvore);
  return n;
}

function textoDaArvore(arvore, acc = []) {
  if (!arvore) return acc;
  if (typeof arvore === 'string') { acc.push(arvore); return acc; }
  const filhos = arvore.children || [];
  for (const f of filhos) textoDaArvore(f, acc);
  if (arvore.rendered) textoDaArvore(arvore.rendered, acc);
  return acc;
}

(async () => {
  let TestRenderer;
  try {
    TestRenderer = require('react-test-renderer');
  } catch {
    console.log('PULADO: react-test-renderer não está instalado (npm i -D react-test-renderer)');
    process.exit(0);
  }
  const React = require('react');

  const App = require(path.join(alvo, 'App.js')).default;

  // ===== CASO 1: CONVIDADO (sem token salvo) =====
  SEGREDO = null;
  // `act` SÍNCRONO: roda o render + efeitos de layout até o commit, e NÃO drena
  // promises pendentes — é exatamente o frame que o usuário vê antes de o
  // `await lerSessao()` resolver. (Um `await flush()` mediria o segundo frame e
  // daria verde falso em qualquer versão; ver §5.6 do aceite.)
  global.IS_REACT_ACT_ENVIRONMENT = true;
  let arvoreConvidado;
  TestRenderer.act(() => {
    arvoreConvidado = TestRenderer.create(React.createElement(App));
  });
  const spinners = contarSpinners(arvoreConvidado.toJSON());
  checar('F12 (convidado): zero ActivityIndicator no commit síncrono', spinners === 0, `spinners=${spinners}`);

  const textos = textoDaArvore(arvoreConvidado.toJSON()).join(' | ');
  checar('F12 (convidado): o primeiro frame já é a lista/o vazio',
    /Alarmes/.test(textos) && /Convidado/.test(textos),
    textos.slice(0, 90));
  checar('F12 (convidado): o primeiro frame NÃO anuncia "entrar na conta"',
    !/Entrar na conta/.test(textos));

  // ===== CASO 2 (controle positivo): COM token salvo =====
  // Aqui o gate é legítimo: há sessão a restaurar, e mostrar o indicador evita
  // pintar o convidado para quem é conta e trocar a tela meio segundo depois.
  SEGREDO = JSON.stringify({ token: 'tk', usuario: { id: 'u1', nome: 'QA', email: 'q@t' } });
  let arvoreLogado;
  TestRenderer.act(() => {
    arvoreLogado = TestRenderer.create(React.createElement(App));
  });
  const spinnersLogado = contarSpinners(arvoreLogado.toJSON());
  checar('F12 (controle): com token salvo o gate aparece no commit síncrono',
    spinnersLogado === 1, `spinners=${spinnersLogado}`);

  console.log(`\n>>> ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
})().catch((e) => {
  console.error('ERRO na sonda:', e && e.stack ? e.stack : e);
  process.exit(3);
});
