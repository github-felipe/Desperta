// Sonda de ponta: a janela em que o FORMULÁRIO do sheet reaparece durante o
// upload (regressão C4, achada pela QA no efeito de `[visivel, contaAtual]`).
//
// O efeito que recalcula a contagem rodava também `setModoCadastro(true)` e
// `setProgresso(null)` quando `contaAtual` mudava (null → u1 no login). Como
// `progresso` só é reposto no primeiro `aoProgredir`, entre o toque e o fim do
// PRIMEIRO POST a tela voltava ao formulário — e quem estava em "Entrar" via o
// título virar "Criar conta".
//
// Critério: ZERO amostras com os três campos visíveis durante o upload, e
// progresso presente desde o toque.
//
// Uso: node scripts/probe-c4-janela-formulario.cjs <dir-do-build> [atrasoMs]
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
process.env.EXPO_PUBLIC_API_URL = 'http://srv.test';
const path = require('path');

const alvo = process.argv[2];
if (!alvo) {
  console.error('uso: node scripts/probe-c4-janela-formulario.cjs <dir-do-build> [atrasoMs]');
  process.exit(2);
}
const OUT = alvo;
const ATRASO = Number(process.argv[3] ?? process.env.ATRASO_POST_MS ?? 300);

// ---------- plataforma (mesmo stub das outras sondas) ----------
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
  useAudioPlayer: () => ({ play: SemEfeito, pause: SemEfeito, seekTo: SemEfeito, remove: SemEfeito, loop: false, volume: 1 }),
  // Player imperativo: o som do disparo nasce em `servicos/alarmeSonoro`, fora
  // de componente, então não há hook para ele.
  createAudioPlayer: () => ({
    play: SemEfeito, pause: SemEfeito, seekTo: SemEfeito, remove: SemEfeito, loop: false, volume: 1,
  }),
});
registrar('@m:haptics', {
  notificationAsync: async () => {},
  impactAsync: async () => {},
  NotificationFeedbackType: { Success: 'success', Error: 'error', Warning: 'warning' },
  ImpactFeedbackStyle: { Light: 'light', Medium: 'medium', Heavy: 'heavy' },
});
{
  const React = require('react');
  registrar('@m:datepicker', {
    default: React.forwardRef((props, ref) => React.createElement('DateTimePicker', { ...props, ref })),
    DateTimePickerAndroid: { open: SemEfeito, dismiss: SemEfeito },
  });
  const Icone = React.forwardRef((props, ref) => React.createElement('Ionicons', { ...props, ref }));
  Icone.displayName = 'Ionicons';
  registrar('@m:icons', {
    default: { Ionicons: Icone },
    Ionicons: Icone,
    glyphMap: new Proxy({}, { get: () => 'help-circle-outline' }),
  });
}
registrar('@m:docpicker', { getDocumentAsync: async () => ({ canceled: true }) });
registrar('@m:asset', { default: 1 });

// ---------- servidor com POST lento ----------
let srv = [];
let posts = 0;
function jwtFake(extra) {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64')
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${b64({ alg: 'HS256' })}.${b64({ sub: 'u1', ...extra, exp: Math.floor(Date.now() / 1000) + 3600 })}.sg`;
}
const TOKEN = jwtFake({ nome: 'QA' });
const resp = (o, s = 200) => ({ ok: s < 300, status: s, async json() { return o; } });
const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url);
  const corpo = opts.body ? JSON.parse(opts.body) : null;
  if (u.includes('/v1/auth/')) return resp({ token: TOKEN, usuario: { id: 'u1', nome: 'QA', email: 'qa@t' } });
  if (u.endsWith('/v1/me')) return resp({ id: 'u1', nome: 'QA', email: 'qa@t' });
  if (u.includes('/v1/alarmes/')) return resp({ data: srv.find((a) => a.id === u.split('/v1/alarmes/')[1]) });
  if (u.endsWith('/v1/alarmes')) {
    if (!opts.method || opts.method === 'GET') return resp({ data: srv, meta: {} });
    posts++;
    // POST LENTO: é o que expõe a janela — o progresso zerado só volta quando
    // este primeiro POST termina.
    await dormir(ATRASO);
    const novo = { ...corpo, id: `srv_${posts}`, usuario_id: 'u1', excluido: false, criado_em: '', atualizado_em: '' };
    srv.push(novo);
    return resp({ data: novo }, 201);
  }
  return resp({}, 404);
};

// ---------- árvore ----------
const React = require('react');
let TR;
try {
  TR = require('react-test-renderer');
} catch {
  console.log('PULADO: react-test-renderer não está instalado');
  process.exit(0);
}
const flush = async (n = 200) => { for (let i = 0; i < n; i++) await Promise.resolve(); };
function visivel(no) {
  let p = no;
  while (p) {
    if (p.type === 'Modal' && p.props && p.props.visible === false) return false;
    p = p.parent;
  }
  return true;
}
const textosVisiveis = (a) => a.root.findAll((x) => x.type === 'Text' && visivel(x))
  .map((t) => (Array.isArray(t.props.children) ? t.props.children.flat(Infinity).join('') : String(t.props.children ?? '')));
const campoPorRotulo = (a, r) => a.root.findAll(
  (n) => n.props && n.props.accessibilityLabel === r && typeof n.props.onChangeText === 'function' && visivel(n),
)[0];
const clicavel = (a, re) => a.root.findAll(
  (n) => n.props && typeof n.props.onPress === 'function' && visivel(n)
    && re.test(n.findAll((x) => x.type === 'Text').map((t) => String(t.props.children ?? '')).join('')),
)[0];
const amostra = (a) => {
  const ts = textosVisiveis(a);
  const prog = ts.find((t) => /^Enviando \d+ de \d+…$/.test(t)) || null;
  const campos = ['Nome', 'E-mail', 'Senha'].filter((r) => campoPorRotulo(a, r)).length;
  const tituloLogin = ts.includes('Entrar');
  return { progresso: prog, campos, modoLogin: tituloLogin };
};

let falhas = 0;
const checar = (nome, ok, detalhe) => {
  console.log(`${ok ? 'OK   ' : 'FALHA'} ${nome}${detalhe ? ' — ' + detalhe : ''}`);
  if (!ok) falhas++;
};

(async () => {
  const App = require(path.join(OUT, 'App.js')).default;
  const local = require(path.join(OUT, 'src/servicos/alarmesLocal.js'));
  const dados = (r, h) => ({
    rotulo: r, horario: h, dias_semana: ['seg'], ativo: true, soneca_minutos: 5,
    limite_sonecas: 2, audio: 'system_default', audio_nome: 'Padrão', desafios: [],
  });

  let arvore;
  await TR.act(async () => { arvore = TR.create(React.createElement(App)); await flush(); });
  await TR.act(async () => {
    await local.criarAlarmeLocal(dados('L1', '07:00'));
    await local.criarAlarmeLocal(dados('L2', '08:00'));
    await local.criarAlarmeLocal(dados('L3', '09:00'));
    await flush();
  });

  await TR.act(async () => { clicavel(arvore, /^Sincronizar$/).props.onPress(); await flush(); });
  await dormir(60);
  await TR.act(async () => { await flush(); });
  await TR.act(async () => {
    campoPorRotulo(arvore, 'Nome')?.props.onChangeText('QA');
    campoPorRotulo(arvore, 'E-mail')?.props.onChangeText('qa@teste.com');
    campoPorRotulo(arvore, 'Senha')?.props.onChangeText('segredo123');
    await flush();
  });

  const botao = clicavel(arvore, /^Criar conta e enviar 3 alarmes/);
  if (!botao) {
    checar('C4 o botão do sheet anuncia os 3 alarmes locais', false, 'botão não encontrado');
    process.exit(1);
  }
  const t0 = Date.now();
  let p;
  TR.act(() => { p = botao.props.onPress(); });

  const linha = [];
  const AMOSTRAS = 18;
  for (let i = 0; i < AMOSTRAS; i++) {
    await TR.act(async () => { await flush(50); });
    await dormir(50);
    await TR.act(async () => { await flush(50); });
    linha.push({ t: Date.now() - t0, ...amostra(arvore) });
  }
  await TR.act(async () => { await p; await flush(200); });
  await dormir(120);
  await TR.act(async () => { await flush(); });

  console.log(`\nPOST lento de ${ATRASO} ms — t(ms) | progresso | campos | formulário`);
  for (const s of linha) {
    const direita = s.campos === 3 ? 'Criar conta (3 campos)' : s.modoLogin ? 'Entrar (2 campos)' : '—';
    console.log(`${String(s.t).padStart(5)} | ${String(s.progresso || '-').padEnd(16)} | ${s.campos} | ${direita}`);
  }

  const janelaForm = linha.filter((s) => s.campos >= 2);
  const comProgresso = linha.filter((s) => s.progresso);
  const naPrimeiraAmostra = linha[0];
  console.log('');
  checar('C4 nenhuma amostra com formulário visível durante o upload',
    janelaForm.length === 0,
    janelaForm.length
      ? `${janelaForm.length}/${linha.length} (de ${janelaForm[0].t}ms a ${janelaForm[janelaForm.length - 1].t}ms)`
      : `0/${linha.length}`);
  checar('C4 o progresso "Enviando N de 3…" está na PRIMEIRA amostra',
    Boolean(naPrimeiraAmostra && naPrimeiraAmostra.progresso), JSON.stringify(naPrimeiraAmostra));
  checar('C4 o progresso acompanha todo o upload',
    comProgresso.length >= Math.min(linha.length, Math.floor(ATRASO / 50)),
    `${comProgresso.length}/${linha.length} amostras com progresso`);
  checar('C4 os 3 alarmes sobem (uma vez cada)',
    srv.length === 3 && posts === 3, `servidor=${srv.length} POSTs=${posts}`);

  // ===== Cenário 2: o MESMO upload, mas a pessoa entrou pelo modo "Entrar"
  // O outro lado medido pela QA: além do progresso sumir, o modo do formulário
  // era reescrito (`setModoCadastro(true)`) e quem estava em "Entrar" via o
  // título virar "Criar conta" com o campo Nome reaparecendo, no meio do envio.
  await TR.act(async () => { arvore.unmount(); });
  memAS.clear();
  memSS.clear();
  srv = [];
  posts = 0;
  let arvore2;
  await TR.act(async () => { arvore2 = TR.create(React.createElement(App)); await flush(); });
  await TR.act(async () => {
    await local.criarAlarmeLocal(dados('L1', '07:00'));
    await local.criarAlarmeLocal(dados('L2', '08:00'));
    await flush();
  });
  await TR.act(async () => { clicavel(arvore2, /^Sincronizar$/).props.onPress(); await flush(); });
  await dormir(60);
  await TR.act(async () => { await flush(); });
  const troca = clicavel(arvore2, /Já tem uma conta/);
  if (!troca) {
    checar('C4 (login) a alternância para "Entrar" existe', false);
  } else {
    await TR.act(async () => { troca.props.onPress(); await flush(); });
    await TR.act(async () => {
      campoPorRotulo(arvore2, 'E-mail')?.props.onChangeText('qa@teste.com');
      campoPorRotulo(arvore2, 'Senha')?.props.onChangeText('segredo123');
      await flush();
    });
    const antes = amostra(arvore2);
    checar('C4 (login) antes do toque: modo "Entrar", sem campo Nome',
      antes.modoLogin && antes.campos === 2, JSON.stringify(antes));

    const botaoLogin = clicavel(arvore2, /^Entrar( e enviar \d+ alarmes?)?$/);
    if (!botaoLogin) {
      checar('C4 (login) o botão de entrar existe', false);
    } else {
      let p2;
      TR.act(() => { p2 = botaoLogin.props.onPress(); });
      const duranteLogin = [];
      for (let i = 0; i < 6; i++) {
        await TR.act(async () => { await flush(50); });
        await dormir(40);
        await TR.act(async () => { await flush(50); });
        duranteLogin.push(amostra(arvore2));
      }
      await TR.act(async () => { await p2; await flush(200); });
      await dormir(120);
      await TR.act(async () => { await flush(); });

      const virouCadastro = duranteLogin.filter((s) => s.campos === 3);
      const comForm = duranteLogin.filter((s) => s.campos >= 2);
      checar('C4 (login) o modo NÃO vira "Criar conta" durante o upload',
        virouCadastro.length === 0,
        virouCadastro.length ? `${virouCadastro.length}/${duranteLogin.length} amostras com 3 campos` : '0 amostras');
      checar('C4 (login) nenhum formulário visível durante o upload',
        comForm.length === 0,
        comForm.length ? `${comForm.length}/${duranteLogin.length}` : `0/${duranteLogin.length}`);
    }
  }

  console.log(`\n>>> ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
})().catch((e) => {
  console.error('ERRO na sonda:', (e && e.stack) || e);
  process.exit(3);
});
