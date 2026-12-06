// SONDA — o RÓTULO do sheet de sincronização, lido no RENDER (card F9).
//
// Por que ela existe: o `harness-convidado.cjs` mede `contarPendentesPara(id)`
// — e essa função sempre deu a resposta certa. O defeito estava 1 camada
// acima: `SheetSincronizacao` decidia a contagem por conta própria e, no ramo
// `contaAtual === null` (o do RELOGIN, quando o usuário já saiu e está em modo
// convidado), chamava `contarAlarmesLocais()`. Resultado: o botão prometia
// "Entrar e enviar 2 alarmes" para dois alarmes que já estavam na nuvem.
//
// Testar a função não pega isso. Esta sonda monta o App REAL, abre o sheet e
// lê o TEXTO do botão nos dois estados — convidado puro (deve contar) e depois
// do logout (não deve contar) — além de conferir que o login não posta nada.
//
// Uso: node scripts/probe-rotulo-sheet.cjs <dir-do-build>   (build do App.tsx)
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
process.env.EXPO_PUBLIC_API_URL = 'http://srv.test';
const path = require('path');

const alvo = process.argv[2];
if (!alvo) {
  console.error('uso: node scripts/probe-rotulo-sheet.cjs <dir-do-build>');
  process.exit(2);
}
const OUT = alvo;

// ---------- plataforma ----------
const memAS = new Map();
const memSS = new Map();

const AsyncStorage = {
  async getItem(k) { return memAS.has(k) ? memAS.get(k) : null; },
  async setItem(k, v) { memAS.set(k, v); },
  async removeItem(k) { memAS.delete(k); },
  async getAllKeys() { return [...memAS.keys()]; },
  async multiGet(ks) { return ks.map((k) => [k, memAS.get(k) ?? null]); },
  async multiSet(pares) { for (const [k, v] of pares) memAS.set(k, v); },
  async multiRemove(ks) { for (const k of ks) memAS.delete(k); },
  async clear() { memAS.clear(); },
  __mem: memAS,
};

const SecureStore = {
  async getItemAsync(k) { return memSS.has(k) ? memSS.get(k) : null; },
  async setItemAsync(k, v) { memSS.set(k, v); },
  async deleteItemAsync(k) { memSS.delete(k); },
  async isAvailableAsync() { return true; },
  getItem(k) { return memSS.has(k) ? memSS.get(k) : null; },
  setItem(k, v) { memSS.set(k, v); },
  removeItem(k) { memSS.delete(k); },
  __reset() { memSS.clear(); },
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
  async scheduleNotificationAsync() { return `n${Math.random()}`; },
  async cancelScheduledNotificationAsync() {},
  async cancelAllScheduledNotificationsAsync() {},
  async getAllScheduledNotificationsAsync() { return []; },
  async getPresentedNotificationsAsync() { return []; },
  async dismissNotificationAsync() {},
  addNotificationReceivedListener() { return { remove() {} }; },
  addNotificationResponseReceivedListener() { return { remove() {} }; },
  async getLastNotificationResponseAsync() { return null; },
};

/** `react-native` de mentira: host components, para o renderer coletar props. */
const RN = {
  Platform: { OS: 'ios', select: (o) => o.ios ?? o.default },
  StyleSheet: {
    create: (o) => o,
    flatten: (s) => (Array.isArray(s) ? Object.assign({}, ...s.map(RN.StyleSheet.flatten)) : s || {}),
    absoluteFillObject: {},
    hairlineWidth: 1,
  },
  useColorScheme: () => 'dark',
  useWindowDimensions: () => ({ width: 360, height: 800, scale: 2, fontScale: 1 }),
  AccessibilityInfo: {
    announceForAccessibility() {},
    setAccessibilityFocus() {},
    isReduceMotionEnabled: async () => false,
    addEventListener() { return { remove() {} }; },
  },
  PixelRatio: { get: () => 2, getFontScale: () => 1, roundToNearestPixel: (v) => v },
  AppState: { addEventListener: () => ({ remove() {} }), currentState: 'active' },
  Keyboard: { addListener: () => ({ remove() {} }), removeListener() {}, dismiss() {} },
  BackHandler: { addEventListener: () => ({ remove() {} }), removeEventListener() {}, exitApp() {} },
  Dimensions: { get: () => ({ width: 360, height: 800, scale: 2, fontScale: 1 }) },
  Alert: { alert: (...a) => { (globalThis.__ALERTAS = globalThis.__ALERTAS || []).push(a); } },
  Linking: { openURL: async () => {} },
  findNodeHandle: () => null,
  View: 'View',
  Text: 'Text',
  TextInput: 'TextInput',
  Pressable: 'Pressable',
  ScrollView: 'ScrollView',
  FlatList: 'FlatList',
  Modal: 'Modal',
  Switch: 'Switch',
  ActivityIndicator: 'ActivityIndicator',
  KeyboardAvoidingView: 'KeyboardAvoidingView',
  SafeAreaView: 'SafeAreaView',
  Image: 'Image',
};

const Module = require('module');
const original = Module._resolveFilename;
// Sempre o `node_modules` do PROJETO — e o build NÃO deve ter o seu próprio.
// Se o App e a sonda resolverem `react` por caminhos diferentes, o React acusa
// "Invalid hook call" (duas cópias no processo). Os pacotes nativos são
// interceptados abaixo por `require.cache`, então não precisam existir no build.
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
  if (pedido === '@expo/vector-icons') return '@m:icons';
  if (pedido === 'expo-audio') return '@m:audio';
  if (pedido === 'expo-haptics') return '@m:haptics';
  if (pedido === '@react-native-community/datetimepicker') return '@m:datepicker';
  if (pedido === 'expo-document-picker') return '@m:docpicker';
  if (/\.(wav|mp3|m4a|ogg|png|jpg|ttf)$/.test(pedido)) return '@m:asset';
  return original.call(this, pedido, ...resto);
};
const registrar = (id, exports) => {
  require.cache[id] = { id, filename: id, loaded: true, exports: { ...exports, __esModule: true } };
};
registrar('@m:as', { default: AsyncStorage });
registrar('@m:notif', Notifications);
registrar('@m:rn', { ...RN, default: RN });
registrar('@m:ss', SecureStore);
registrar('@m:sb', { StatusBar: 'StatusBar' });
registrar('@m:sac', {
  SafeAreaProvider: 'SafeAreaProvider',
  SafeAreaView: 'SafeAreaView',
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
});
registrar('@m:audio', {
  setAudioModeAsync: async () => {},
  useAudioPlayer: () => ({ play() {}, pause() {}, seekTo() {}, remove() {}, loop: false, volume: 1 }),
  // Player imperativo: o som do disparo nasce em `servicos/alarmeSonoro`, fora
  // de componente, então não há hook para ele.
  createAudioPlayer: () => ({
    play() {}, pause() {}, seekTo() {}, remove() {}, loop: false, volume: 1,
  }),
});
registrar('@m:haptics', {
  notificationAsync: async () => {},
  impactAsync: async () => {},
  NotificationFeedbackType: { Success: 'success', Error: 'error', Warning: 'warning' },
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' },
});
registrar('@m:datepicker', {
  default: (() => {
    const React = require('react');
    return React.forwardRef((props, ref) => React.createElement('DateTimePicker', { ...props, ref }));
  })(),
  DateTimePickerAndroid: { open() {}, dismiss() {} },
});
registrar('@m:docpicker', { getDocumentAsync: async () => ({ canceled: true }) });
registrar('@m:asset', { default: 1 });
{
  const React = require('react');
  const Icone = React.forwardRef((props, ref) => React.createElement('Ionicons', { ...props, ref }));
  Icone.displayName = 'Ionicons';
  registrar('@m:icons', {
    default: { Ionicons: Icone },
    Ionicons: Icone,
    glyphMap: new Proxy({}, { get: () => 'help-circle-outline' }),
  });
}

// ---------- servidor em memória ----------
function jwtFake(extra) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64')
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${b64({ alg: 'HS256' })}.${b64({ sub: 'u1', ...extra, exp: Math.floor(Date.now() / 1000) + 3600 })}.sg`;
}
const TOKEN = jwtFake({ nome: 'Ana' });
const srv = { alarmes: [], seq: 0, posts: 0 };
const resp = (o, s = 200) => ({ ok: s < 300, status: s, async json() { return o; } });
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url);
  const corpo = opts.body ? JSON.parse(opts.body) : null;
  if (u.includes('/v1/auth/')) return resp({ token: TOKEN, usuario: { id: 'u1', nome: 'Ana', email: 'a@t' } });
  if (u.endsWith('/v1/me')) return resp({ id: 'u1', nome: 'Ana', email: 'a@t' });
  if (u.includes('/v1/alarmes/')) return resp({ data: srv.alarmes.find((a) => a.id === u.split('/v1/alarmes/')[1]) });
  if (u.endsWith('/v1/alarmes')) {
    if (!opts.method || opts.method === 'GET') return resp({ data: srv.alarmes, meta: {} });
    srv.posts++;
    const novo = { ...corpo, id: `alm_${++srv.seq}`, usuario_id: 'u1', excluido: false, criado_em: '', atualizado_em: '' };
    srv.alarmes.push(novo);
    return resp({ data: novo }, 201);
  }
  return resp({}, 404);
};

// ---------- utilidades de árvore ----------
let falhas = 0;
function checar(nome, ok, detalhe) {
  console.log(`${ok ? 'OK   ' : 'FALHA'} ${nome}${detalhe ? ' — ' + detalhe : ''}`);
  if (!ok) falhas++;
}
const flush = async (n = 300) => { for (let i = 0; i < n; i++) await Promise.resolve(); };

/** `Modal visible={false}` no stub ainda desenha os filhos: subo a árvore. */
function visivel(no) {
  let p = no;
  while (p) {
    if (p.type === 'Modal' && p.props && p.props.visible === false) return false;
    p = p.parent;
  }
  return true;
}
const txtDe = (p) => p.findAll((x) => x.type === 'Text')
  .map((x) => (Array.isArray(x.props.children) ? x.props.children.flat(Infinity).join('') : String(x.props.children ?? '')))
  .join('').trim();
const botoesVisiveis = (t) => t.root.findAll((n) => n.type === 'Pressable' && visivel(n)).map(txtDe).filter(Boolean);
const bot = (t, rotulo) => t.root.findAll((n) => n.type === 'Pressable' && visivel(n)).find((p) => txtDe(p) === rotulo);

const dados = (rotulo, horario) => ({
  rotulo, horario, dias_semana: ['seg'], ativo: true, soneca_minutos: 5, limite_sonecas: 2,
  audio: 'system_default', audio_nome: 'Padrão', desafios: [],
});

(async () => {
  let TestRenderer;
  try {
    TestRenderer = require('react-test-renderer');
  } catch {
    console.log('PULADO: react-test-renderer não está instalado (npm i -D react-test-renderer)');
    process.exit(0);
  }
  const React = require('react');
  const TR = TestRenderer;
  const assentar = async () => {
    await TR.act(async () => {
      await flush();
      await new Promise((r) => setTimeout(r, 30));
      await flush();
    });
  };

  const App = require(path.join(OUT, 'App.js')).default;
  const repo = require(path.join(OUT, 'src/servicos/repositorioAlarmes.js'));

  let t;
  TR.act(() => { t = TR.create(React.createElement(App)); });
  await assentar();

  // Dois alarmes NASCIDOS no aparelho (convidado puro).
  await TR.act(async () => {
    await repo.criar(null, dados('Acordar', '07:00'));
    await repo.criar(null, dados('Correr', '06:00'));
  });

  // ===== 1. CONVIDADO PURO: o rótulo DEVE contar os 2 que a conta vai receber
  await TR.act(async () => { bot(t, 'Sincronizar').props.onPress(); await flush(); });
  await assentar();
  checar('F9 (convidado puro) o botão conta os 2 que a conta nova recebe',
    botoesVisiveis(t).includes('Criar conta e enviar 2 alarmes'), botoesVisiveis(t).join(' / '));

  let campos = t.root.findAll((n) => n.type === 'TextInput');
  await TR.act(async () => {
    campos[0].props.onChangeText('Ana');
    campos[1].props.onChangeText('a@t');
    campos[2].props.onChangeText('senha123');
    await flush();
  });
  await assentar();
  await TR.act(async () => { await bot(t, 'Criar conta e enviar 2 alarmes').props.onPress(); await flush(); });
  await assentar();
  checar('F9 criar conta sobe os 2 uma única vez',
    srv.alarmes.length === 2 && srv.posts === 2, `servidor=${srv.alarmes.length} POSTs=${srv.posts}`);
  checar('F9 depois de entrar o slot do cabeçalho vira "Sair"',
    botoesVisiveis(t).includes('Sair'));

  // ===== 2. SAIR (a cópia fica no aparelho carimbada com a conta)
  await TR.act(async () => { bot(t, 'Sair').props.onPress(); await flush(); });
  await assentar();
  const alerta = (globalThis.__ALERTAS || []).slice(-1)[0];
  checar('F9 o logout pede confirmação (não apaga a agenda nem pergunta de novo)',
    Boolean(alerta) && Array.isArray(alerta[2]));
  if (alerta) {
    await TR.act(async () => {
      alerta[2].find((b) => b.text === 'Sair').onPress();
      await flush();
    });
    await assentar();
  }
  checar('F9 depois de sair o slot volta a "Sincronizar"', botoesVisiveis(t).includes('Sincronizar'));

  // ===== 3. RELOGIN: o rótulo NÃO pode contar o que já está na nuvem
  await TR.act(async () => { bot(t, 'Sincronizar').props.onPress(); await flush(); });
  await assentar();
  const mentiraCadastro = botoesVisiveis(t).find((r) => /^Criar conta e enviar \d+ alarmes?$/.test(r));
  checar('F9 RELOGIN (cadastro): o botão NÃO mostra contagem',
    !mentiraCadastro, mentiraCadastro ? `mostra ${JSON.stringify(mentiraCadastro)}` : 'sem contagem');

  const troca = bot(t, 'Já tem uma conta? Entrar');
  checar('F9 RELOGIN: a alternância para o modo login existe', Boolean(troca));
  if (troca) {
    await TR.act(async () => { troca.props.onPress(); await flush(); });
    await assentar();
    const mentiraLogin = botoesVisiveis(t).find((r) => /^Entrar e enviar \d+ alarmes?$/.test(r));
    checar('F9 RELOGIN (login): "Entrar e enviar N alarmes" não aparece',
      !mentiraLogin, mentiraLogin ? `mostra ${JSON.stringify(mentiraLogin)}` : 'sem contagem');

    campos = t.root.findAll((n) => n.type === 'TextInput');
    await TR.act(async () => {
      campos[0].props.onChangeText('a@t');
      campos[1].props.onChangeText('senha123');
      await flush();
    });
    await assentar();
    const postsAntes = srv.posts;
    await TR.act(async () => { await bot(t, 'Entrar').props.onPress(); await flush(); });
    await assentar();
    checar('F9 RELOGIN: entrar não posta nenhum alarme novo',
      srv.posts === postsAntes && srv.alarmes.length === 2,
      `POSTs nesta entrada=${srv.posts - postsAntes} servidor=${srv.alarmes.length}`);
    checar('F9 RELOGIN: depois de entrar o slot volta a "Sair"', botoesVisiveis(t).includes('Sair'));
  }

  console.log(`\n>>> ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
})().catch((e) => {
  console.error('ERRO na sonda:', (e && e.stack) || e);
  process.exit(3);
});
