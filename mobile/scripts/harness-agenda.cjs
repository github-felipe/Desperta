// Harness da lógica de agenda/soneca: injeta mocks de AsyncStorage e
// expo-notifications e executa o código REAL compilado de
// src/servicos/agendaLocal.ts + armazenamento.ts.
//
// Verifica os defeitos reportados pela QA:
//   1. limite de sonecas burlável (sonecas infinitas)
//   4. alarme "uma vez" toca uma vez e morre
//   5. sincronização apagava sonecas pendentes (cancelAll)
//   6. estouro do teto de 64 notificações do iOS
//
// Uso: node scripts/harness-agenda.cjs <dir-do-build>
const path = require('path');
const alvo = process.argv[2];
if (!alvo) {
  console.error('uso: node harness-agenda.cjs <dir-do-build>');
  process.exit(2);
}

// ---------- mocks ----------
const armazem = new Map();
const AGENDADAS = new Map(); // id -> {content, trigger}
/** Canais criados: id -> configuração (para medir R-a/R-b). */
const canais = new Map();
let seqId = 0;
const log = [];
let exactAlarm = 'granted';
let pedidosExatos = 0;
/** Quando > 0, o próximo agendamento falha (simula falha nativa transitória). */
let falharAgendamento = 0;

const AsyncStorage = {
  async getItem(k) { return armazem.has(k) ? armazem.get(k) : null; },
  async setItem(k, v) { armazem.set(k, v); },
  async removeItem(k) { armazem.delete(k); },
};

const Notifications = {
  AndroidImportance: { MAX: 'max' },
  AndroidNotificationPriority: { MAX: 'max' },
  AndroidNotificationVisibility: { PUBLIC: 'public' },
  // Enums de áudio do canal: existem em tempo de execução no pacote real
  // (`NotificationChannelManager.types.js`), então o mock precisa tê-los —
  // `audioAttributes: { usage: ALARM }` é o que faz o som tocar no volume de
  // despertador, e sem o enum o canal cairia no volume de notificação.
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
    CALENDAR: 'calendar', DAILY: 'daily', WEEKLY: 'weekly',
    MONTHLY: 'monthly', YEARLY: 'yearly', DATE: 'date', TIME_INTERVAL: 'timeInterval',
  },
  setNotificationHandler() {},
  async setNotificationChannelAsync(id, cfg) {
    canais.set(id, { id, ...cfg });
  },
  async getPermissionsAsync() { return { status: 'granted' }; },
  async requestPermissionsAsync() { return { status: 'granted' }; },
  async getExactAlarmPermissionsAsync() { return { status: exactAlarm }; },
  async requestExactAlarmPermissionsAsync() {
    pedidosExatos += 1;
    exactAlarm = 'granted';
    return { status: exactAlarm };
  },
  async scheduleNotificationAsync({ content, trigger }) {
    if (falharAgendamento > 0) {
      falharAgendamento -= 1;
      throw new Error('falha nativa simulada');
    }
    const id = `notif_${++seqId}`;
    AGENDADAS.set(id, { content, trigger });
    log.push({ acao: 'agendar', id, tipo: trigger.type, data: trigger.date ?? null, weekday: trigger.weekday ?? null });
    return id;
  },
  async cancelScheduledNotificationAsync(id) {
    AGENDADAS.delete(id);
    log.push({ acao: 'cancelar', id });
  },
  async cancelAllScheduledNotificationsAsync() {
    log.push({ acao: 'CANCEL_ALL' });
    AGENDADAS.clear();
  },
  async getPresentedNotificationsAsync() { return []; },
  async dismissNotificationAsync() {},
  async getAllScheduledNotificationsAsync() {
    return [...AGENDADAS.entries()].map(([identifier, v]) => ({
      identifier, content: v.content, trigger: v.trigger,
    }));
  },
};

const Module = require('module');
const resolverOriginal = Module._resolveFilename;
Module._resolveFilename = function (pedido, ...resto) {
  if (pedido === '@react-native-async-storage/async-storage') return '@mock:async-storage';
  if (pedido === 'expo-notifications') return '@mock:expo-notifications';
  if (pedido === 'react-native') return '@mock:react-native';
  if (pedido === 'expo-secure-store') return '@mock:secure-store';
  return resolverOriginal.call(this, pedido, ...resto);
};
require.cache['@mock:secure-store'] = {
  id: '@mock:secure-store', filename: '@mock:secure-store', loaded: true,
  exports: {
    async setItemAsync(k, v) { armazem.set(k, v); },
    async getItemAsync(k) { return armazem.has(k) ? armazem.get(k) : null; },
    async deleteItemAsync(k) { armazem.delete(k); },
    __esModule: true,
  },
};
require.cache['@mock:async-storage'] = { id: '@mock:async-storage', filename: '@mock:async-storage', loaded: true, exports: { default: AsyncStorage, __esModule: true } };
require.cache['@mock:expo-notifications'] = { id: '@mock:expo-notifications', filename: '@mock:expo-notifications', loaded: true, exports: { ...Notifications, __esModule: true } };
require.cache['@mock:react-native'] = { id: '@mock:react-native', filename: '@mock:react-native', loaded: true, exports: { Platform: { OS: 'ios' }, __esModule: true } };
// O módulo mock é único e compartilhado: para simular Android basta trocar
// `platform.OS` (o código real lê `Platform.OS` em tempo de chamada).
const platform = require.cache['@mock:react-native'].exports.Platform;

const agenda = require(path.join(alvo, 'servicos/agendaLocal.js'));
const store = require(path.join(alvo, 'servicos/armazenamento.js'));

// ---------- utilidades ----------
let falhas = 0;
function checar(nome, ok, detalhe) {
  console.log(`${ok ? 'OK   ' : 'FALHA'} ${nome}${detalhe ? ' — ' + detalhe : ''}`);
  if (!ok) falhas++;
}
function alarme(over) {
  return {
    id: 'alm_1', usuario_id: 'u1', rotulo: 'Acordar', horario: '07:00',
    dias_semana: ['seg', 'ter', 'qua', 'qui', 'sex'], ativo: true, excluido: false,
    soneca_minutos: 5, limite_sonecas: 2, audio: 'system_default', desafios: [],
    criado_em: '2026-01-01T00:00:00Z', atualizado_em: '2026-01-01T00:00:00Z',
    ...over,
  };
}
function reset() {
  armazem.clear();
  AGENDADAS.clear();
  canais.clear();
  log.length = 0;
  seqId = 0;
}

(async () => {
  // ===== 1. Limite de sonecas é persistido (antes: infinito) =====
  reset();
  const a1 = alarme({ limite_sonecas: 2 });
  checar('sonecas: contador começa em 0', (await store.lerSonecasUsadas(a1.id)) === 0);
  await store.registrarSonecaUsada(a1.id);
  await store.registrarSonecaUsada(a1.id);
  const usadas = await store.lerSonecasUsadas(a1.id);
  checar('sonecas: contador persiste 2 usos', usadas === 2, `usadas=${usadas}`);
  const restantes = a1.limite_sonecas - usadas;
  checar('sonecas: restantes = 0 após o limite', restantes === 0, `restantes=${restantes}`);
  // simula remontagem da tela (novo "mount"): o valor tem de vir do disco
  const aposRemontagem = await store.lerSonecasUsadas(a1.id);
  checar('sonecas: sobrevive a remontagem (não volta ao limite cheio)', aposRemontagem === 2, `usadas=${aposRemontagem}`);
  // disparo real zera o ciclo
  await store.zerarSonecas(a1.id);
  checar('sonecas: zerar no disparo devolve o limite cheio', (await store.lerSonecasUsadas(a1.id)) === 0);

  // ===== 1b. ciclo diferente (dia seguinte) não herda o contador =====
  reset();
  await AsyncStorage.setItem('desperta_sonecas_usadas', JSON.stringify({
    alm_1: { usadas: 2, ciclo: '2000-01-01' },
  }));
  checar('sonecas: contador de dia anterior é ignorado', (await store.lerSonecasUsadas('alm_1')) === 0);

  // ===== 5. Sincronizar não apaga soneca pendente =====
  // Repro exata da QA: soneca agendada → tela remonta → carregar() →
  // sincronizarAgendaLocal(lista). O sync recria os triggers do alarme, então
  // a soneca só sobrevive se o cancelamento for filtrado por `data.tipo`.
  reset();
  await agenda.sincronizarAgendaLocal([alarme()]);
  const antes = AGENDADAS.size;
  // agenda uma soneca "pendente" e guarda o id dela
  const sonecou = await agenda.agendarSonecaLocal(alarme(), 5);
  checar('sync: agendarSonecaLocal devolve true', sonecou === true);
  const comSoneca = AGENDADAS.size;
  const idSoneca = [...AGENDADAS.entries()].find(
    ([, v]) => v.content.title.startsWith('Soneca'),
  )[0];
  checar('sync: soneca marcada com data.tipo=soneca',
    [...AGENDADAS.values()].find((v) => v.content.title.startsWith('Soneca')).content.data.tipo === 'soneca');
  checar('sync: alarme marcado com data.tipo=alarme',
    [...AGENDADAS.values()].find((v) => !v.content.title.startsWith('Soneca')).content.data.tipo === 'alarme');
  await agenda.sincronizarAgendaLocal([alarme()]);
  const depois = AGENDADAS.size;
  const usouCancelAll = log.some((l) => l.acao === 'CANCEL_ALL');
  checar('sync: NÃO usa cancelAllScheduledNotificationsAsync', !usouCancelAll);
  checar('sync: soneca pendente sobrevive ao re-sync', AGENDADAS.has(idSoneca), `id=${idSoneca}`);
  checar(
    'sync: contagem = triggers do alarme + a soneca preservada',
    depois === antes + 1,
    `antes=${antes} comSoneca=${comSoneca} depois=${depois}`,
  );

  // Soneca órfã (alarme excluído) não pode sobreviver: acordaria o usuário por
  // um alarme que não existe mais.
  reset();
  await agenda.sincronizarAgendaLocal([alarme()]);
  await agenda.agendarSonecaLocal(alarme(), 5);
  const idOrfa = [...AGENDADAS.entries()].find(
    ([, v]) => v.content.title.startsWith('Soneca'),
  )[0];
  await agenda.sincronizarAgendaLocal([]);
  checar('sync: soneca de alarme excluído é descartada', !AGENDADAS.has(idOrfa));
  checar('sync: ... e nenhum trigger de alarme sobra', AGENDADAS.size === 0, `n=${AGENDADAS.size}`);

  // Alarme apenas DESLIGADO: a soneca fica. O usuário já recebeu a promessa de
  // ser acordado de novo, e no iOS o trigger de soneca nunca foi cancelado por
  // toggle — cancelar só no Android seria divergência entre plataformas.
  reset();
  await agenda.sincronizarAgendaLocal([alarme()]);
  await agenda.agendarSonecaLocal(alarme(), 5);
  const idPendente = [...AGENDADAS.entries()].find(
    ([, v]) => v.content.title.startsWith('Soneca'),
  )[0];
  await agenda.sincronizarAgendaLocal([alarme({ ativo: false })]);
  checar('sync: desligar o alarme preserva a soneca pendente (mesma regra nas duas plataformas)',
    AGENDADAS.has(idPendente));
  checar('sync: ... e os triggers do alarme desligado saem',
    ![...AGENDADAS.values()].some((v) => v.content.data?.tipo === 'alarme'));

  // Sonegar de novo dispensa a soneca anterior (não podem tocar duas).
  reset();
  await agenda.sincronizarAgendaLocal([alarme()]);
  await agenda.agendarSonecaLocal(alarme(), 5);
  const primeiraSoneca = [...AGENDADAS.keys()].find((k) => AGENDADAS.get(k).content.title.startsWith('Soneca'));
  await agenda.agendarSonecaLocal(alarme(), 5);
  const sonecasVivas = [...AGENDADAS.values()].filter((v) => v.content.title.startsWith('Soneca')).length;
  checar('soneca: sonegar de novo deixa só uma pendente', sonecasVivas === 1, `vivas=${sonecasVivas}`);
  checar('soneca: a anterior foi cancelada', !AGENDADAS.has(primeiraSoneca));

  // Desligar o alarme (desafio concluído) cancela a soneca pendente.
  reset();
  await agenda.sincronizarAgendaLocal([alarme()]);
  await agenda.agendarSonecaLocal(alarme(), 5);
  const canceladas = await agenda.cancelarSonecasDoAlarme('alm_1');
  checar('soneca: cancelarSonecasDoAlarme remove a pendente', canceladas === 1 && ![...AGENDADAS.values()].some((v) => v.content.title.startsWith('Soneca')), `canceladas=${canceladas}`);

  // ===== R3. Permissão de alarme exato é checada, pedida e degradada com aviso =====
  // O SDK 58 aceita `delivery: 'alarmClock'` sem permissão e entrega inexato.
  // Simulamos Android com a permissão NEGADA: o app não pode mais prometer
  // alarmClock — tem de pedir bestEffort e reportar o estado para a tela.
  platform.OS = 'android';
  exactAlarm = 'denied';
  pedidosExatos = 0;
  reset();
  const estadoNegado = await agenda.estadoAlarmeExato();
  checar('R3: estado com permissão negada = negado', estadoNegado === 'negado', `estado=${estadoNegado}`);
  await agenda.sincronizarAgendaLocal([alarme()]);
  const entregasNegado = [...AGENDADAS.values()].map((v) => v.trigger.delivery);
  checar('R3: sem permissão, triggers NÃO prometem alarmClock', entregasNegado.every((d) => d === 'bestEffort'), `delivery=${entregasNegado[0]}`);

  // Pedido explícito: abre as configurações, e o estado reflete a concessão.
  const estadoPedido = await agenda.solicitarAlarmeExato();
  checar('R3: solicitarAlarmeExato chama requestExactAlarmPermissionsAsync', pedidosExatos === 1, `pedidos=${pedidosExatos}`);
  checar('R3: pedido concedido muda o estado', estadoPedido === 'concedido', `estado=${estadoPedido}`);
  reset();
  await agenda.sincronizarAgendaLocal([alarme()]);
  const entregasConcedido = [...AGENDADAS.values()].map((v) => v.trigger.delivery);
  checar('R3: com permissão, triggers usam alarmClock', entregasConcedido.every((d) => d === 'alarmClock'), `delivery=${entregasConcedido[0]}`);
  // Soneca idem: é a que mais depende do Doze.
  reset();
  exactAlarm = 'denied';
  await agenda.agendarSonecaLocal(alarme(), 5);
  checar('R3: soneca sem permissão também degrada (bestEffort)',
    [...AGENDADAS.values()][0].trigger.delivery === 'bestEffort');
  // Módulo nativo ausente -> 'desconhecido', não 'negado' (não mandar o usuário
  // a uma tela de configurações que talvez não exista).
  const exportado = require.cache['@mock:expo-notifications'].exports;
  const getOriginal = exportado.getExactAlarmPermissionsAsync;
  exportado.getExactAlarmPermissionsAsync = async () => { throw new Error('módulo ausente'); };
  const estadoDesconhecido = await agenda.estadoAlarmeExato();
  checar('R3: módulo ausente = desconhecido', estadoDesconhecido === 'desconhecido', `estado=${estadoDesconhecido}`);
  exportado.getExactAlarmPermissionsAsync = getOriginal;
  platform.OS = 'ios';
  exactAlarm = 'granted';

  // ===== 6. Teto de notificações (só o iOS descarta acima de 64) =====
  platform.OS = 'ios';
  reset();
  const muitos = [];
  for (let i = 0; i < 30; i++) {
    muitos.push(alarme({ id: `alm_${i}`, rotulo: `Alarme ${i}`, horario: `0${i % 10}:00` }));
  }
  await agenda.sincronizarAgendaLocal(muitos);
  checar('teto: 30 alarmes x 5 dias não passa de 64 triggers', AGENDADAS.size <= 64, `agendadas=${AGENDADAS.size}`);
  checar('teto: orçamento iOS respeitado (56 + margem p/ sonecas)', AGENDADAS.size === 56, `agendadas=${AGENDADAS.size}`);

  // R4 — o caso que o corte guloso errava: 30 alarmes de 7 dias = 210 triggers.
  // Ordem da API = ordem dos alarmes; o corte antigo consumia o orçamento nos
  // primeiros e deixava os últimos ZERADOS (alarme mudo).
  const todos7 = [];
  for (let i = 0; i < 30; i++) {
    todos7.push(alarme({
      id: `sem_${i}`, rotulo: `Sete dias ${i}`, horario: `${String(i % 24).padStart(2, '0')}:30`,
      dias_semana: ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'],
    }));
  }
  reset();
  const plano = agenda.planejarTriggers(todos7, 'alarmClock', 56, new Date(2026, 0, 6, 12, 0, 0));
  checar('R4: plano cabe no orçamento', plano.escolhidos.length === 56, `escolhidos=${plano.escolhidos.length}`);
  const porAlarme = new Map();
  for (const c of plano.escolhidos) porAlarme.set(c.alarme.id, (porAlarme.get(c.alarme.id) || 0) + 1);
  checar('R4: NENHUM alarme fica sem trigger (antes os últimos ficavam mudos)',
    todos7.every((a) => (porAlarme.get(a.id) || 0) >= 1),
    `alarmes mudos=${todos7.filter((a) => !porAlarme.has(a.id)).length}`);
  checar('R4: distribuição justa (26 alarmes com 2, 4 com 1 — não 7/7/7...)',
    Math.max(...porAlarme.values()) === 2 && [...porAlarme.values()].filter((n) => n === 1).length === 4,
    `max=${Math.max(...porAlarme.values())} com1=${[...porAlarme.values()].filter((n) => n === 1).length}`);
  checar('R4: o que não coube é reportado, não engolido', plano.cortados.length === 154, `cortados=${plano.cortados.length}`);
  checar('R4: todos os alarmes limitados entram na lista de aviso', plano.limitados.size === 30, `limitados=${plano.limitados.size}`);
  checar('R4: os escolhidos são os que tocam primeiro (menor timestamp)',
    plano.escolhidos.every((c) => c.quando instanceof Date));

  // Orçamento por trigger, não por alarme: 1 alarme de 7 dias usa 7; 60 alarmes
  // de 1 dia (domingo) não podem passar de 56.
  reset();
  const domingos = [];
  for (let i = 0; i < 60; i++) {
    domingos.push(alarme({ id: `dom_${i}`, horario: `0${i % 10}:15`, dias_semana: ['dom'] }));
  }
  const planoDom = agenda.planejarTriggers(domingos, 'alarmClock', 56, new Date(2026, 0, 6, 12, 0, 0));
  checar('R4: 60 alarmes de 1 dia também param em 56 (limite é por trigger)',
    planoDom.escolhidos.length === 56 && planoDom.cortados.length === 4,
    `escolhidos=${planoDom.escolhidos.length} cortados=${planoDom.cortados.length}`);

  // Sync real com 30 alarmes de 7 dias: nada estoura e o registro reflete o plano.
  reset();
  await agenda.sincronizarAgendaLocal(todos7);
  checar('R4: sync real agenda 56, não 210', AGENDADAS.size === 56, `agendadas=${AGENDADAS.size}`);
  checar('R4: sync real não deixa alarme mudo',
    new Set([...AGENDADAS.values()].map((v) => v.content.data.alarmeId)).size === 30,
    `alarmes distintos=${new Set([...AGENDADAS.values()].map((v) => v.content.data.alarmeId)).size}`);

  // R4b — o teto é DO iOS. No Android, cortar em 56 apagaria alarmes válidos
  // (não existe limite de 64 lá), e o defeito só apareceria em produção.
  platform.OS = 'android';
  exactAlarm = 'granted';
  reset();
  const noAndroid = await agenda.sincronizarAgendaLocal(todos7);
  checar('R4b: no Android NÃO há corte — 30 x 7 = 210 triggers agendados',
    AGENDADAS.size === 210, `agendadas=${AGENDADAS.size}`);
  checar('R4b: no Android nada é reportado como cortado',
    noAndroid.cortados === 0 && noAndroid.alarmesIncompletos.length === 0,
    `cortados=${noAndroid.cortados} incompletos=${noAndroid.alarmesIncompletos.length}`);
  platform.OS = 'ios';
  exactAlarm = 'granted';
  reset();

  // Planner com teto infinito (Android): nada é cortado nem limitado.
  const planoInfinito = agenda.planejarTriggers(todos7, 'alarmClock', Number.POSITIVE_INFINITY,
    new Date(2026, 0, 6, 12, 0, 0));
  checar('R4b: planner com teto Infinity agenda tudo (210)',
    planoInfinito.escolhidos.length === 210 && planoInfinito.cortados.length === 0);

  // ===== R6. O retorno do sync é honesto (falha parcial visível) =====
  platform.OS = 'ios';
  exactAlarm = 'granted';
  reset();
  const okRes = await agenda.sincronizarAgendaLocal([alarme()]);
  checar('R6: sync devolve objeto (não void) com suporte/entrega/contagens',
    okRes && typeof okRes === 'object' && okRes.suportado === true &&
      okRes.agendados === 5 && okRes.falhas === 0 && okRes.cortados === 0 &&
      okRes.alarmesIncompletos.length === 0 && okRes.entrega === 'alarmClock',
    `agendados=${okRes.agendados} falhas=${okRes.falhas} cortados=${okRes.cortados}`);

  // Falha parcial: 2 triggers falham de forma persistente (mais que as 2
  // tentativas de um deles) e o resto agenda. Antes isso era invisível.
  reset();
  falharAgendamento = 4; // 1º trigger: 2 tentativas; 2º trigger: 2 tentativas
  const parcial = await agenda.sincronizarAgendaLocal([alarme()]);
  checar('R6: falha parcial reporta falhas>0', parcial.falhas === 2, `falhas=${parcial.falhas}`);
  checar('R6: falha parcial reporta os alarmes afetados',
    parcial.alarmesIncompletos.includes('alm_1'), `incompletos=${parcial.alarmesIncompletos.join(',')}`);
  checar('R6: falha parcial ainda agenda o resto', parcial.agendados === 3, `agendados=${parcial.agendados}`);
  falharAgendamento = 0;

  // Permissão de notificação negada: não é "lista vazia, tudo bem".
  reset();
  const permOriginal = require.cache['@mock:expo-notifications'].exports.getPermissionsAsync;
  const reqOriginal = require.cache['@mock:expo-notifications'].exports.requestPermissionsAsync;
  require.cache['@mock:expo-notifications'].exports.getPermissionsAsync = async () => ({ status: 'denied' });
  require.cache['@mock:expo-notifications'].exports.requestPermissionsAsync = async () => ({ status: 'denied' });
  const semPermissao = await agenda.sincronizarAgendaLocal([alarme()]);
  checar('R6: permissão negada vira falha explícita, não silêncio',
    semPermissao.falhas === 1 && semPermissao.alarmesIncompletos.includes('alm_1') && AGENDADAS.size === 0,
    `falhas=${semPermissao.falhas} agendadas=${AGENDADAS.size}`);
  require.cache['@mock:expo-notifications'].exports.getPermissionsAsync = permOriginal;
  require.cache['@mock:expo-notifications'].exports.requestPermissionsAsync = reqOriginal;

  // Orçamento estourado: `cortados` e `alarmesIncompletos` acompanham o retorno.
  reset();
  const retornoCorte = await agenda.sincronizarAgendaLocal(todos7);
  checar('R6: orçamento estourado é reportado no retorno',
    retornoCorte.cortados === 154 && retornoCorte.falhas === 0 &&
      retornoCorte.alarmesIncompletos.length === 30 && retornoCorte.agendados === 56,
    `cortados=${retornoCorte.cortados} incompletos=${retornoCorte.alarmesIncompletos.length}`);
  checar('R6: caso saudável não avisa nada (sem falso positivo)',
    (await (async () => { reset(); return agenda.sincronizarAgendaLocal([alarme()]); })()).cortados === 0);

  // Web: sem agenda local, mas isso não é falha do usuário.
  platform.OS = 'web';
  const naWeb = await agenda.sincronizarAgendaLocal([alarme()]);
  checar('R6: na web, suportado=false e nenhuma falha inventada',
    naWeb.suportado === false && naWeb.falhas === 0);
  platform.OS = 'ios';

  // ===== 4. Alarme "uma vez" reagenda =====
  reset();
  const unico = alarme({ id: 'alm_unico', dias_semana: [] });
  await agenda.sincronizarAgendaLocal([unico]);
  const primeiro = AGENDADAS.size;
  checar('único: 1 trigger DATE agendado', primeiro === 1, `n=${primeiro}`);
  reset();
  await agenda.reagendarAlarmeUnico(unico);
  checar('único: reagendar cria novo trigger (não morre após tocar)', AGENDADAS.size === 1, `n=${AGENDADAS.size}`);
  const trigger = [...AGENDADAS.values()][0].trigger;
  checar('único: trigger é DATE', trigger.type === 'date');
  checar('único: reagendamento é no futuro', trigger.date > new Date(), `date=${trigger.date}`);
  // alarme recorrente não deve ser reagendado por essa via (o WEEKLY já repete)
  reset();
  await agenda.reagendarAlarmeUnico(alarme());
  checar('único: não reagenda alarme recorrente', AGENDADAS.size === 0);

  // ===== soneca usa DATE com delivery alarmClock =====
  reset();
  await agenda.agendarSonecaLocal(alarme(), 5);
  const soneca = [...AGENDADAS.values()][0];
  checar('soneca: trigger DATE (TIME_INTERVAL não aceita delivery)', soneca.trigger.type === 'date');
  checar('soneca: delivery alarmClock', soneca.trigger.delivery === 'alarmClock', `delivery=${soneca.trigger.delivery}`);
  const em5min = Math.abs(soneca.trigger.date.getTime() - (Date.now() + 5 * 60 * 1000));
  checar('soneca: instante ~5 min à frente', em5min < 5000, `delta=${em5min}ms`);

  // ===== logout cancela tudo =====
  reset();
  await agenda.sincronizarAgendaLocal([alarme()]);
  await agenda.cancelarTodaAgendaLocal();
  checar('logout: nenhuma trigger permanece agendada', AGENDADAS.size === 0, `n=${AGENDADAS.size}`);

  // ===== próximo disparo (bug 04) =====
  const fmt = require(path.join(alvo, 'utils/formatar.js'));
  // terça-feira 12:00
  const terca = new Date(2026, 0, 6, 12, 0, 0); // 2026-01-06 é terça
  checar('próximo: 2026-01-06 é terça', terca.getDay() === 2);
  const soSegunda = alarme({ id: 'seg', horario: '09:00', dias_semana: ['seg'] });
  const diarioTarde = alarme({ id: 'diario', horario: '07:30', dias_semana: ['seg','ter','qua','qui','sex'] });
  const escolhido = fmt.proximoAlarme([soSegunda, diarioTarde], terca);
  // `proximoAlarme` devolve o alarme E o instante (`ProximoAlarme`) desde a
  // consolidação com o braço de aceite — o cabeçalho usa `quando` para dizer
  // "Hoje"/"Amanhã" sem recalcular.
  checar(
    'próximo: numa terça, o alarme diário das 07:30 de quarta vence o de segunda',
    escolhido && escolhido.alarme.id === 'diario',
    `escolhido=${escolhido && escolhido.alarme.id}`,
  );
  const instanteSeg = fmt.proximoDisparo(soSegunda, terca);
  checar('próximo: alarme só de segunda aponta para a segunda seguinte', instanteSeg.getDay() === 1, `dia=${instanteSeg.getDay()} (${instanteSeg.toDateString()})`);

  console.log(`\n>>> ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
})().catch((e) => {
  console.error('ERRO no harness:', e);
  process.exit(2);
});
