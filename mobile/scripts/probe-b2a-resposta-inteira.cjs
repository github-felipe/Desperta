// SONDA B2-A — o campo de resposta recusa decimal em questão INTEIRA?
//
// O gerador nunca dividiu (medido: 216 000 questões, 0 fracionárias), então o
// relato "conta com vírgula infinita" é o CAMPO, não a conta: `1,333333` era
// exibido com quantas casas o usuário digitasse, a comparação é estrita
// (`valor === questao.resposta`) e o app respondia "Resposta incorreta" sem
// nunca dizer que a resposta é inteira.
//
// Esta sonda monta `TelaDesafioAlarme` REAL e digita no TextInput REAL — o
// `onChangeText` que o usuário aciona. Assere quatro coisas:
//   A. questão inteira não exibe vírgula, e a truncação preserva o que o
//      usuário quis dizer (`15,0` -> `15`, não `150`);
//   B. digitar vírgula e responder dá o MOTIVO ("número inteiro"), não
//      "Resposta incorreta", e o campo volta a ficar vazio (não prende o
//      usuário com um `1` truncado que ele não digitou);
//   C. o caminho legítimo continua inteiro: `42` acerta, `−5` com o botão ±
//      acerta, e o teclado de questão sem negativo é `number-pad` (sem tecla de
//      decimal no Android: TYPE_CLASS_NUMBER puro);
//   D. CONTROLE NEGATIVO — questão de resposta FRACIONÁRIA (7/3) volta a exibir
//      `2,333333` e não recebe o aviso de inteiro. Sem isso a sonda passaria
//      com um `inteiro: true` cravado no código, que é a correção errada.
//
// Uso: node scripts/probe-b2a-resposta-inteira.cjs <dir-do-build>
//   (build de TelaDesafioAlarme.tsx: tsc src/telas/TelaDesafioAlarme.tsx ...)
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const path = require('path');

const alvo = process.argv[2];
if (!alvo) {
  console.error('uso: node scripts/probe-b2a-resposta-inteira.cjs <dir-do-build>');
  process.exit(2);
}
// Absoluto: `require.resolve` resolve relativo ao ARQUIVO da sonda, não ao cwd.
const OUT = path.resolve(alvo);

// ---------- stubs de plataforma ----------
const memAS = new Map();
const AsyncStorage = {
  async getItem(k) { return memAS.has(k) ? memAS.get(k) : null; },
  async setItem(k, v) { memAS.set(k, v); },
  async removeItem(k) { memAS.delete(k); },
  async getAllKeys() { return [...memAS.keys()]; },
  async multiGet(ks) { return ks.map((k) => [k, memAS.get(k) ?? null]); },
  async multiSet(pares) { for (const [k, v] of pares) memAS.set(k, v); },
  async multiRemove(ks) { for (const k of ks) memAS.delete(k); },
  async clear() { memAS.clear(); },
};

const Notifications = {
  AndroidImportance: { MAX: 'max' },
  AndroidNotificationPriority: { MAX: 'max' },
  AndroidNotificationVisibility: { PUBLIC: 'public' },
  SchedulableTriggerInputTypes: {
    CALENDAR: 'calendar', DAILY: 'daily', WEEKLY: 'weekly', MONTHLY: 'monthly',
    YEARLY: 'yearly', DATE: 'date', TIME_INTERVAL: 'timeInterval',
  },
  setNotificationHandler() {},
  async setNotificationChannelAsync() {},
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

/** Registra o que o app ANUNCIOU ao leitor de tela (par do liveRegion no iOS). */
const anuncios = [];

const RN = {
  Platform: { OS: 'android', select: (o) => o.android ?? o.default },
  StyleSheet: {
    create: (o) => o,
    flatten: (s) => (Array.isArray(s) ? Object.assign({}, ...s.map(RN.StyleSheet.flatten)) : s || {}),
    absoluteFillObject: {},
    hairlineWidth: 1,
  },
  useColorScheme: () => 'dark',
  useWindowDimensions: () => ({ width: 360, height: 800, scale: 2, fontScale: 1 }),
  AccessibilityInfo: {
    announceForAccessibility(m) { anuncios.push(String(m)); },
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
registrar('@m:ss', {
  async getItemAsync() { return null; }, async setItemAsync() {}, async deleteItemAsync() {},
  getItem() { return null; }, setItem() {}, removeItem() {},
});
registrar('@m:sb', { StatusBar: 'StatusBar' });
registrar('@m:sac', {
  SafeAreaProvider: 'SafeAreaProvider',
  SafeAreaView: 'SafeAreaView',
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
});
registrar('@m:audio', {
  setAudioModeAsync: async () => {},
  useAudioPlayer: () => ({ play() {}, pause() {}, seekTo() {}, remove() {}, loop: false, volume: 1 }),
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

// ---------- a questão é controlada pela sonda, não sorteada ----------
// O gerador real é inteiro por construção; aqui o que muda entre os casos é
// justamente a resposta, para exercitar os DOIS lados do portão
// `Number.isInteger`. Trocar o módulo (em vez de mockar a tela) mantém o resto
// do caminho igual ao do aparelho: hook, filtro, comparação estrita.
const caminhoGerador = require.resolve(path.join(OUT, 'desafios/gerador.js'));
let questaoAtual = null;
require.cache[caminhoGerador] = {
  id: caminhoGerador,
  filename: caminhoGerador,
  loaded: true,
  exports: {
    __esModule: true,
    gerarQuestao: () => questaoAtual,
  },
};

const { TelaDesafioAlarme } = require(path.join(OUT, 'telas/TelaDesafioAlarme.js'));

let falhas = 0;
function checar(nome, ok, detalhe) {
  console.log(`${ok ? 'OK   ' : 'FALHA'} ${nome}${detalhe ? ' — ' + detalhe : ''}`);
  if (!ok) falhas++;
}
const flush = async (n = 200) => { for (let i = 0; i < n; i++) await Promise.resolve(); };

const alarme = {
  id: 'alm_b2a', usuario_id: 'u1', rotulo: 'Acordar', horario: '07:00', dias_semana: ['seg'],
  ativo: true, excluido: false, soneca_minutos: 5, limite_sonecas: 0, audio: 'system_default',
  desafios: [{ id: 'd1', categoria: 'matematica', tipo: 'aritmetica', quantidade: 1, dificuldade: 'facil' }],
  criado_em: '', atualizado_em: '',
};

/** Monta a tela com uma questão fixa e devolve os acessórios de interação. */
async function montar(questao) {
  questaoAtual = questao;
  const React = require('react');
  const TR = require('react-test-renderer');
  let t;
  await TR.act(async () => {
    t = TR.create(React.createElement(TelaDesafioAlarme, { alarme, modoTeste: true, aoConcluir: () => {} }));
    await flush();
  });
  const input = () => t.root.findAll((n) => n.type === 'TextInput')[0];
  // Total, não parcial: quando a versão SEM a correção aceita a resposta
  // errada, a tela troca por "Alarme desligado" e o TextInput some. Devolver
  // `undefined` deixa a sonda relatar a falha real em vez de estourar no meio
  // e esconder as asserções seguintes (era o que acontecia no controle
  // negativo).
  const valor = () => {
    const i = input();
    return i && i.props ? i.props.value : '<sem campo: tela já concluiu>';
  };
  const digitar = async (texto) => {
    const i = input();
    if (!i || !i.props) return valor();
    await TR.act(async () => { i.props.onChangeText(texto); await flush(); });
    return valor();
  };
  const responder = async () => {
    const i = input();
    if (!i || !i.props) return;
    await TR.act(async () => { await i.props.onSubmitEditing(); await flush(); });
  };
  const textos = () => t.root.findAll((n) => n.type === 'Text')
    .map((x) => (Array.isArray(x.props.children) ? x.props.children.flat(Infinity).join('') : String(x.props.children ?? '')))
    .join(' | ');
  const desmontar = () => { TR.act(() => { t.unmount(); }); };
  return { t, input, valor, digitar, responder, textos, desmontar };
}

(async () => {
  // ===== 1. QUESTÃO INTEIRA: a vírgula não aparece, e a cauda cai =====
  {
    const q = { titulo: 'Aritmética', subtitulo: 'Calcule', enunciado: '3 × 5 + 0', resposta: 15, aceitaNegativo: false };
    const ui = await montar(q);

    checar('B2-A: teclado de questão inteira sem negativo é `number-pad`',
      ui.input().props.keyboardType === 'number-pad',
      `keyboardType=${JSON.stringify(ui.input().props.keyboardType)}`);

    checar('B2-A: questão inteira se anuncia como inteira ao leitor de tela',
      /inteiro/i.test(String(ui.input().props.accessibilityHint || '')),
      `hint=${JSON.stringify(ui.input().props.accessibilityHint)}`);

    const casos = [
      ['1,5', '1', 'vírgula corta a cauda'],
      ['1.5', '1', 'ponto decimal corta a cauda'],
      ['15,0', '15', '`15,0` é o inteiro escrito com vírgula — vira `15`, não `150`'],
      ['1,333333', '1', 'a "vírgula infinita" do relato não sobrevive ao campo'],
      ['10,999', '10', 'cauda longa não arrasta dígitos para o inteiro'],
      ['42', '42', 'dígitos puros passam intactos'],
    ];
    for (const [entrada, esperado, desc] of casos) {
      const v = await ui.digitar(entrada);
      checar(`B2-A: digitar ${JSON.stringify(entrada)} -> ${JSON.stringify(v)} (${desc})`,
        v === esperado, `esperado ${JSON.stringify(esperado)}`);
    }
    checar('B2-A: nenhum valor exibido contém separador decimal',
      !/[.,]/.test(await ui.digitar('987,654321')));

    // ===== 1b. O AVISO NASCE NA TECLA, NÃO NO SUBMIT =====
    // No aparelho chega um `onChangeText` por tecla e o valor controlado já não
    // tem a vírgula: sem o aviso na digitação, o usuário digita `1,333333` às
    // cegas e só descobre o motivo ao apertar "Responder".
    await ui.digitar('1,5');
    checar('B2-A: digitar vírgula já avisa, antes de responder',
      /número inteiro/i.test(ui.textos()), ui.textos().slice(0, 160));
    await ui.digitar('1');
    checar('B2-A: o aviso sai quando a digitação deixa de ter separador',
      !/número inteiro/i.test(ui.textos()), ui.textos().slice(0, 160));

    // ===== 2. RESPONDER COM VÍRGULA: o motivo, não "Resposta incorreta" =====
    await ui.digitar('15,0');
    const antes = ui.valor();
    await ui.responder();
    const tela = ui.textos();
    checar('B2-A: responder decimal em questão inteira explica o motivo',
      /número inteiro/i.test(tela), tela.slice(0, 160));
    checar('B2-A: ... e NÃO acusa "Resposta incorreta"',
      !/Resposta incorreta/i.test(tela));
    checar('B2-A: o motivo é anunciado ao leitor de tela (liveRegion só vale no Android)',
      anuncios.some((m) => /número inteiro/i.test(m)), JSON.stringify(anuncios.slice(-2)));
    checar('B2-A: o campo truncado é limpo (não prende o usuário com um número que ele não digitou)',
      ui.valor() === '', `antes=${JSON.stringify(antes)} depois=${JSON.stringify(ui.valor())}`);

    // ... e o caminho legítimo continua funcionando depois do aviso
    await ui.digitar('15');
    await ui.responder();
    checar('B2-A: depois do aviso, o inteiro certo ainda resolve o desafio',
      /Alarme desligado/i.test(ui.textos()), ui.textos().slice(0, 160));
    ui.desmontar();
  }

  // ===== 3. QUESTÃO INTEIRA NEGATIVA: teclado com sinal (regressão do B-03) =====
  {
    const q = { titulo: 'Equação', subtitulo: 'x', enunciado: '2x + 10 = 0', resposta: -5, aceitaNegativo: true };
    const ui = await montar(q);
    checar('B2-A: questão inteira negativa mantém o teclado `default` (Android sem tecla de sinal no numeric)',
      ui.input().props.keyboardType === 'default',
      `keyboardType=${JSON.stringify(ui.input().props.keyboardType)}`);
    checar('B2-A: ... e continua sem aceitar decimal',
      (await ui.digitar('-5,5')) === '-5', `valor=${JSON.stringify(ui.valor())}`);

    // o botão ± é o caminho suportado para o sinal
    const maisMenos = ui.t.root.findAll((n) => n.type === 'Pressable' && n.props.accessibilityLabel === 'Trocar o sinal da resposta')[0];
    checar('B2-A: botão ± presente na questão negativa', Boolean(maisMenos));
    if (maisMenos) {
      await ui.digitar('5');
      const TR = require('react-test-renderer');
      await TR.act(async () => { maisMenos.props.onPress(); await flush(); });
      checar('B2-A: ± transforma 5 em -5', ui.valor() === '-5', `valor=${JSON.stringify(ui.valor())}`);
      await ui.responder();
      checar('B2-A: -5 resolve a questão negativa', /Alarme desligado/i.test(ui.textos()));
    }
    ui.desmontar();
  }

  // ===== 3b. DIGITAÇÃO SUJA + BOTÃO ±: o motivo não pode sobreviver à correção =====
  // O ± edita o valor EXIBIDO. Se ele não acompanhar o texto cru, quem digita
  // `5,5`, toca ± e responde leva o aviso de inteiro por uma vírgula que já não
  // está em lugar nenhum — e perde a resposta certa (`-5`) que tinha na frente.
  {
    const q = { titulo: 'Equação', subtitulo: 'x', enunciado: '2x + 10 = 0', resposta: -5, aceitaNegativo: true };
    const ui = await montar(q);
    await ui.digitar('5,5');
    const TR = require('react-test-renderer');
    const maisMenos = ui.t.root.findAll((n) => n.type === 'Pressable' && n.props.accessibilityLabel === 'Trocar o sinal da resposta')[0];
    await TR.act(async () => { maisMenos.props.onPress(); await flush(); });
    checar('B2-A: ± acompanha o texto cru (campo = -5, sem aviso pendente)',
      ui.valor() === '-5' && !/número inteiro/i.test(ui.textos()),
      `valor=${JSON.stringify(ui.valor())} tela=${ui.textos().slice(0, 120)}`);
    await ui.responder();
    checar('B2-A: ... e responder depois do ± resolve, em vez de repetir o aviso',
      /Alarme desligado/i.test(ui.textos()), ui.textos().slice(0, 160));
    ui.desmontar();
  }

  // ===== 4. CONTROLE NEGATIVO: questão FRACIONÁRIA aceita e exibe o decimal =====
  // Se a correção fosse "sempre inteiro", este bloco falharia — é ele que prova
  // que o portão é `Number.isInteger(resposta)` e não uma proibição cega.
  {
    const fracao = 7 / 3;
    const q = { titulo: 'Aritmética', subtitulo: 'Calcule', enunciado: '7 ÷ 3', resposta: fracao, aceitaNegativo: false };
    const ui = await montar(q);
    checar('CONTROLE NEGATIVO: questão fracionária não se anuncia como inteira',
      ui.input().props.accessibilityHint === undefined,
      `hint=${JSON.stringify(ui.input().props.accessibilityHint)}`);
    const v = await ui.digitar('2,333333');
    checar('CONTROLE NEGATIVO: questão fracionária AINDA exibe a vírgula (o portão olha a resposta)',
      v === '2,333333', `valor=${JSON.stringify(v)}`);

    // Antes de responder: é AQUI que a tela ainda tem a área de erro. Checar
    // depois do acerto mediria uma tela que já não tem mensagem nenhuma e
    // passaria por ausência, não por ausência do aviso.
    checar('CONTROLE NEGATIVO: questão fracionária não exibe aviso de inteiro na digitação',
      !/número inteiro/i.test(ui.textos()), ui.textos().slice(0, 160));

    await ui.responder();
    checar('CONTROLE NEGATIVO: questão fracionária não recebe aviso de inteiro',
      !/número inteiro/i.test(ui.textos()), ui.textos().slice(0, 160));
    checar('CONTROLE NEGATIVO: decimal truncado é erro comum, não aviso de inteiro',
      /Resposta incorreta/i.test(ui.textos()), ui.textos().slice(-90));
    // o decimal exato (7/3 em ponto flutuante) resolve — a comparação continua
    // estrita, só o CAMPO deixou de ser o obstáculo
    await ui.digitar(String(fracao).replace('.', ','));
    await ui.responder();
    checar('CONTROLE NEGATIVO: ... e o decimal exato resolve o desafio',
      /Alarme desligado/i.test(ui.textos()), ui.textos().slice(0, 160));
    ui.desmontar();
  }

  console.log(`\n>>> ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
})().catch((e) => {
  console.error('ERRO na sonda:', (e && e.stack) || e);
  process.exit(3);
});
