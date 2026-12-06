// SONDA — troca de conta no mesmo aparelho: o envio acontece? (borda do F9)
//
// O fix do F9 trocou a contagem do rótulo no ramo `contaAtual === null` para
// `contarPendentesPara(null)`, que conta só o que NÃO TEM CARIMBO. Mas
// `enviarParaConta(sessao)` trata como pendente também o carimbado com OUTRA
// conta. Para alarme vindo de outra conta os dois discordam — e, enquanto o
// `App` usava `if (enviarQuantos > 0)` como PORTÃO do envio, discordar matava
// o envio: o usuário criava a conta e os despertadores ficavam no aparelho.
//
// Cenário: 2 alarmes adotados de u2 → sair → criar conta u1.
// Critério: os 2 sobem (servidor=2) e o aparelho fica limpo (locais=0) SEM
// ninguém tocar em "Tentar de novo". O rótulo pode ser conservador; o envio não.
//
// Uso: APP_OUT=<dir-do-build> NODE_PATH=<node_modules> node probe-conta-trocada.cjs
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
process.env.EXPO_PUBLIC_API_URL = 'http://srv.test';
const path = require('path');

const OUT = process.env.APP_OUT || process.argv[2];
if (!OUT) {
  console.error('uso: APP_OUT=<dir-do-build> node scripts/probe-conta-trocada.cjs');
  process.exit(2);
}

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
const SemEfeito = () => {};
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
  setNotificationHandler: SemEfeito,
  setNotificationChannelAsync: async () => {},
  setNotificationCategoryAsync: async () => ({ identifier: 'x', actions: [] }),
  getPermissionsAsync: async () => ({ status: 'granted' }),
  requestPermissionsAsync: async () => ({ status: 'granted' }),
  getExactAlarmPermissionsAsync: async () => ({ status: 'granted', granted: true }),
  requestExactAlarmPermissionsAsync: async () => ({ status: 'granted', granted: true }),
  scheduleNotificationAsync: async () => `n${Math.random()}`,
  cancelScheduledNotificationAsync: async () => {},
  cancelAllScheduledNotificationsAsync: async () => {},
  getAllScheduledNotificationsAsync: async () => [],
  getPresentedNotificationsAsync: async () => [],
  dismissNotificationAsync: async () => {},
  addNotificationReceivedListener: () => ({ remove: SemEfeito }),
  addNotificationResponseReceivedListener: () => ({ remove: SemEfeito }),
  getLastNotificationResponseAsync: async () => null,
};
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
    announceForAccessibility: SemEfeito,
    setAccessibilityFocus: SemEfeito,
    isReduceMotionEnabled: async () => false,
    addEventListener: () => ({ remove: SemEfeito }),
  },
  PixelRatio: { get: () => 2, getFontScale: () => 1, roundToNearestPixel: (v) => v },
  AppState: { addEventListener: () => ({ remove: SemEfeito }), currentState: 'active' },
  Keyboard: { addListener: () => ({ remove: SemEfeito }), removeListener: SemEfeito, dismiss: SemEfeito },
  BackHandler: { addEventListener: () => ({ remove: SemEfeito }), removeEventListener: SemEfeito, exitApp: SemEfeito },
  Dimensions: { get: () => ({ width: 360, height: 800, scale: 2, fontScale: 1 }) },
  Alert: { alert: (...a) => { (globalThis.__ALERTAS = globalThis.__ALERTAS || []).push(a); } },
  Linking: { openURL: async () => {} },
  findNodeHandle: () => null,
  View: 'View', Text: 'Text', TextInput: 'TextInput', Pressable: 'Pressable',
  ScrollView: 'ScrollView', FlatList: 'FlatList', Modal: 'Modal', Switch: 'Switch',
  ActivityIndicator: 'ActivityIndicator', KeyboardAvoidingView: 'KeyboardAvoidingView',
  SafeAreaView: 'SafeAreaView', Image: 'Image',
};

const Module = require('module');
const original = Module._resolveFilename;
// Sempre o `node_modules` do PROJETO — o build das sondas pode não ter um. Se o
// App e a sonda resolverem `react` por caminhos diferentes, o React acusa
// "Invalid hook call" (duas cópias no processo).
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

// ---------- servidor: u1 e u2 ----------
function jwtFake(extra) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64')
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${b64({ alg: 'HS256' })}.${b64({ sub: extra.sub || 'u1', ...extra, exp: Math.floor(Date.now() / 1000) + 3600 })}.sg`;
}
const TOKENS = { u1: jwtFake({ sub: 'u1', nome: 'Ana' }), u2: jwtFake({ sub: 'u2', nome: 'Beto' }) };
const porConta = { u1: [], u2: [] };
const srv = { posts: 0, seq: 0 };
const resp = (o, s = 200) => ({ ok: s < 300, status: s, async json() { return o; } });
const contaDoRequest = (opts) => {
  const h = (opts.headers && (opts.headers.Authorization || opts.headers.authorization)) || '';
  if (h.includes(TOKENS.u2)) return 'u2';
  return 'u1';
};
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url);
  const corpo = opts.body ? JSON.parse(opts.body) : null;
  if (u.includes('/v1/auth/')) {
    // Login/cadastro: sempre u1 nesta sonda.
    return resp({ token: TOKENS.u1, usuario: { id: 'u1', nome: 'Ana', email: 'a@t' } });
  }
  if (u.endsWith('/v1/me')) return resp({ id: 'u1', nome: 'Ana', email: 'a@t' });
  const conta = contaDoRequest(opts);
  if (u.includes('/v1/alarmes/')) {
    return resp({ data: porConta[conta].find((a) => a.id === u.split('/v1/alarmes/')[1]) });
  }
  if (u.endsWith('/v1/alarmes')) {
    if (!opts.method || opts.method === 'GET') return resp({ data: porConta[conta], meta: {} });
    srv.posts++;
    const novo = {
      ...corpo, id: `alm_${++srv.seq}`, usuario_id: conta,
      excluido: false, criado_em: '', atualizado_em: '',
    };
    porConta[conta].push(novo);
    return resp({ data: novo }, 201);
  }
  return resp({}, 404);
};

// ---------- utilidades ----------
let falhas = 0;
const checar = (nome, ok, detalhe) => {
  console.log(`${ok ? 'OK   ' : 'FALHA'} ${nome}${detalhe ? ' — ' + detalhe : ''}`);
  if (!ok) falhas++;
};
const flush = async (n = 300) => { for (let i = 0; i < n; i++) await Promise.resolve(); };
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
const bot = (t, r) => t.root.findAll((n) => n.type === 'Pressable' && visivel(n)).find((p) => txtDe(p) === r);
const campoPorRotulo = (t, r) => t.root.findAll(
  (n) => n.props && n.props.accessibilityLabel === r && typeof n.props.onChangeText === 'function' && visivel(n),
)[0];

const dados = (rotulo, horario) => ({
  rotulo, horario, dias_semana: ['seg'], ativo: true, soneca_minutos: 5, limite_sonecas: 2,
  audio: 'system_default', audio_nome: 'Padrão', desafios: [],
});

(async () => {
  let TR;
  try {
    TR = require('react-test-renderer');
  } catch {
    console.log('PULADO: react-test-renderer não está instalado');
    process.exit(0);
  }
  const React = require('react');
  const assentar = async () => {
    await TR.act(async () => {
      await flush();
      await new Promise((r) => setTimeout(r, 30));
      await flush();
    });
  };

  const App = require(path.join(OUT, 'App.js')).default;
  const repo = require(path.join(OUT, 'src/servicos/repositorioAlarmes.js'));
  const local = require(path.join(OUT, 'src/servicos/alarmesLocal.js'));

  // Estado de partida: 2 alarmes que vieram da conta u2 (adotados no logout) e
  // estão carimbados com ela. O usuário está convidado e vai criar a conta u1.
  await TR.act(async () => {
    await local.criarAlarmeLocal(dados('Da u2 — A', '07:00'));
    await local.criarAlarmeLocal(dados('Da u2 — B', '08:00'));
  });
  const todos = await local.lerAlarmesLocais();
  await TR.act(async () => {
    await local.salvarAlarmesLocais(todos.map((a) => ({ ...a, origem_conta: 'u2' })));
  });
  const carimbados = await local.lerAlarmesLocais();
  checar('F9/troca de conta: 2 locais carimbados com u2 (já não pertencem a u1)',
    carimbados.length === 2 && carimbados.every((a) => a.origem_conta === 'u2'),
    `n=${carimbados.length} carimbos=${carimbados.map((a) => a.origem_conta).join(',')}`);

  const pendentesRotulo = await local.contarPendentesPara(null);
  checar('F9/troca de conta: o rótulo do convidado é CONSERVADOR (não sabe o destino)',
    pendentesRotulo === 0, `contarPendentesPara(null)=${pendentesRotulo}`);

  // Abre o app já nesse estado e cria a conta u1 pelo sheet.
  let t;
  TR.act(() => { t = TR.create(React.createElement(App)); });
  await assentar();

  await TR.act(async () => { bot(t, 'Sincronizar').props.onPress(); await flush(); });
  await assentar();

  const campos = t.root.findAll((n) => n.type === 'TextInput' && visivel(n));
  await TR.act(async () => {
    campos[0].props.onChangeText('Ana');
    campos[1].props.onChangeText('a@t');
    campos[2].props.onChangeText('senha123');
    await flush();
  });
  await assentar();

  const primario = t.root.findAll((n) => n.type === 'Pressable' && visivel(n))
    .map((p) => txtDe(p))
    .find((r) => /^Criar conta( e enviar \d+ alarmes?)?$/.test(r));
  checar('F9/troca de conta: o botão primário de cadastro existe', Boolean(primario), primario || 'ausente');

  const postsAntes = srv.posts;
  await TR.act(async () => { await bot(t, primario).props.onPress(); await flush(); });
  await assentar();
  await new Promise((r) => setTimeout(r, 120));
  await assentar();

  const enviados = srv.posts - postsAntes;
  checar('F9/troca de conta: os 2 alarmes de OUTRA conta SOBEM ao criar a conta nova',
    enviados === 2 && porConta.u1.length === 2,
    `POSTs=${enviados} na conta nova=${porConta.u1.length}`);
  checar('F9/troca de conta: o aparelho fica limpo sem ninguém tocar em "Tentar de novo"',
    (await local.lerAlarmesLocais()).length === 0,
    `locais=${(await local.lerAlarmesLocais()).length}`);
  checar('F9/troca de conta: o cabeçalho passa a "Sair" (a conta entrou mesmo)',
    botoesVisiveis(t).includes('Sair'), botoesVisiveis(t).join(' / '));

  // O relogin na MESMA conta continua não enviando nada: é o que o F9 protege.
  const postsDepois = srv.posts;
  const envio = await repo.enviarParaConta({ usuario: { id: 'u1' }, token: TOKENS.u1 });
  checar('F9 (controle) relogin na mesma conta não posta nada',
    envio.enviados === 0 && srv.posts === postsDepois,
    `enviados=${envio.enviados} POSTs=${srv.posts - postsDepois}`);

  console.log(`\n>>> ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
})().catch((e) => {
  console.error('ERRO na sonda:', (e && e.stack) || e);
  process.exit(3);
});
