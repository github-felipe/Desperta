// Harness do MODO CONVIDADO: prova que alarme agenda e toca sem sessão.
//
// O app é local-first, então "sem conta" é o caminho principal — não o
// degradado. Este harness executa o código REAL de
// `servicos/repositorioAlarmes.ts` + `servicos/alarmesLocal.ts` +
// `servicos/agendaLocal.ts` com AsyncStorage/expo-notifications mockados, e
// verifica:
//
//   1. criar/editar/excluir com `sessao === null` grava e lê do APARELHO;
//   2. o alarme criado sem sessão chega ao agendador (trigger existe);
//   3. desligar o alarme convidado remove o trigger;
//   4. restore sem token = convidado (a lista local não depende de sessão);
//   5. migração: enviar para a conta sobe os locais e limpa o que subiu;
//   6. falha de upload deixa o alarme LOCAL e conta a pendência (nada some);
//   7. o alarme enviado não é duplicado na lista da conta.
//
// Uso: node scripts/harness-convidado.cjs <dir-do-build>
const path = require('path');
const alvo = process.argv[2];
if (!alvo) {
  console.error('uso: node harness-convidado.cjs <dir-do-build>');
  process.exit(2);
}

// ---------- mocks da plataforma ----------
const armazem = new Map();
const AGENDADAS = new Map();
let seq = 0;

const AsyncStorage = {
  async getItem(k) { return armazem.has(k) ? armazem.get(k) : null; },
  async setItem(k, v) { armazem.set(k, v); },
  async removeItem(k) { armazem.delete(k); },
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
  async scheduleNotificationAsync({ content, trigger }) {
    const id = `n${++seq}`;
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
};

const Module = require('module');
const resolverOriginal = Module._resolveFilename;
Module._resolveFilename = function (pedido, ...resto) {
  if (pedido === '@react-native-async-storage/async-storage') return '@mock:as';
  if (pedido === 'expo-notifications') return '@mock:notif';
  if (pedido === 'react-native') return '@mock:rn';
  if (pedido === 'expo-secure-store') return '@mock:ss';
  return resolverOriginal.call(this, pedido, ...resto);
};
require.cache['@mock:as'] = { id: '@mock:as', filename: '@mock:as', loaded: true, exports: { default: AsyncStorage, __esModule: true } };
require.cache['@mock:notif'] = { id: '@mock:notif', filename: '@mock:notif', loaded: true, exports: { ...Notifications, __esModule: true } };
require.cache['@mock:rn'] = { id: '@mock:rn', filename: '@mock:rn', loaded: true, exports: { Platform: { OS: 'ios' }, __esModule: true } };
require.cache['@mock:ss'] = { id: '@mock:ss', filename: '@mock:ss', loaded: true, exports: { async setItemAsync() {}, async getItemAsync() { return null; }, async deleteItemAsync() {}, __esModule: true } };

const repo = require(path.join(alvo, 'servicos/repositorioAlarmes.js'));
const agenda = require(path.join(alvo, 'servicos/agendaLocal.js'));

// ---------- utilidades ----------
let falhas = 0;
function checar(nome, ok, detalhe) {
  console.log(`${ok ? 'OK   ' : 'FALHA'} ${nome}${detalhe ? ' — ' + detalhe : ''}`);
  if (!ok) falhas++;
}
const reset = () => { armazem.clear(); AGENDADAS.clear(); seq = 0; };
const triggers = () => [...AGENDADAS.values()];
const dados = (over = {}) => ({
  rotulo: 'Acordar', horario: '07:00', dias_semana: ['seg', 'ter', 'qua', 'qui', 'sex'],
  ativo: true, soneca_minutos: 5, limite_sonecas: 2, audio: 'system_default',
  audio_nome: 'Padrão do sistema', desafios: [], ...over,
});
const sessao = { token: 'tk', usuario: { id: 'u1', nome: 'QA', email: 'qa@teste.com' } };

(async () => {
  // ===== 1. CRUD sem sessão é local =====
  reset();
  checar('convidado: lista começa vazia', (await repo.listar(null)).length === 0);

  const criado = await repo.criar(null, dados({ rotulo: 'Convidado' }));
  checar('convidado: criar devolve alarme com id local', criado.id.startsWith('local_'), `id=${criado.id}`);
  checar('convidado: criar NÃO inventa usuario_id', criado.usuario_id === '');
  const depoisDeCriar = await repo.listar(null);
  checar('convidado: criar aparece na lista', depoisDeCriar.length === 1);

  await repo.editar(null, criado, dados({ rotulo: 'Renomeado', horario: '06:30' }));
  const editado = (await repo.listar(null))[0];
  checar('convidado: editar persiste no aparelho', editado.rotulo === 'Renomeado' && editado.horario === '06:30');

  // ===== 2. O alarme convidado AGENDA (é o ponto do card) =====
  const lista = await repo.listar(null);
  const resultado = await agenda.sincronizarAgendaLocal(lista);
  checar('convidado: sync declara suporte', resultado.suportado === true);
  checar('convidado: alarme sem sessão chegou ao agendador', triggers().length > 0, `triggers=${triggers().length}`);
  checar('convidado: nenhum alarme ficou mudo', resultado.falhas === 0 && resultado.alarmesIncompletos.length === 0,
    `falhas=${resultado.falhas} incompletos=${resultado.alarmesIncompletos.length}`);
  const conteudo = triggers()[0] && triggers()[0].content;
  checar('convidado: o trigger carrega o alarme certo', Boolean(conteudo) && /Renomeado/.test(String(conteudo.title)));

  // ===== 3. Desligar remove os triggers do alarme =====
  const alvoDesligar = (await repo.listar(null))[0];
  await repo.editar(null, alvoDesligar, dados({ rotulo: 'Renomeado', horario: '06:30', ativo: false }));
  await agenda.sincronizarAgendaLocal(await repo.listar(null));
  const deAlarme = triggers().filter((v) => v.content.data && v.content.data.tipo === 'alarme');
  checar('convidado: desligar o alarme tira os triggers de despertador', deAlarme.length === 0, `n=${deAlarme.length}`);

  // ===== 4. Excluir é local e não deixa lixo =====
  const paraExcluir = (await repo.listar(null))[0];
  await repo.excluir(null, paraExcluir);
  checar('convidado: excluir remove do aparelho', (await repo.listar(null)).length === 0);

  // ===== 5. Restore sem token continua convidado =====
  reset();
  await repo.criar(null, dados({ rotulo: 'Offline' }));
  // "Abrir o app de novo": nada de sessão, lista lida do armazenamento.
  const aposReabrir = await repo.listar(null);
  checar('restore sem token: continua convidado com os alarmes locais', aposReabrir.length === 1 && aposReabrir[0].rotulo === 'Offline');

  // ===== 6. Migração: enviar para a conta =====
  reset();
  await repo.criar(null, dados({ rotulo: 'A' }));
  await repo.criar(null, dados({ rotulo: 'B', horario: '08:00' }));
  const enviados = [];
  const progresso = [];
  // O POST é mockado: o que importa é a contabilidade, não a rede.
  const api = require(path.join(alvo, 'api/alarmes.js'));
  api.criarAlarme = async (_s, d) => { enviados.push(d.rotulo); return { ...d, id: 'srv_' + d.rotulo }; };

  const resultadoEnvio = await repo.enviarParaConta(sessao, (feitos, total) => progresso.push(`${feitos}/${total}`));
  checar('migração: os 2 alarmes subiram', resultadoEnvio.enviados === 2 && enviados.length === 2, `enviados=${enviados.join(',')}`);
  checar('migração: nada fica pendente quando tudo sobe', resultadoEnvio.pendentes === 0);
  checar('migração: progresso reporta 0/2 e 1/2 antes de enviar', progresso.join(' ') === '0/2 1/2', `progresso=${progresso.join(' ')}`);
  checar('migração: o aparelho fica sem cópia depois do envio', (await repo.listar(null)).length === 0);

  // ===== 7. Falha parcial: o que falhou continua local =====
  reset();
  await repo.criar(null, dados({ rotulo: 'OK1' }));
  await repo.criar(null, dados({ rotulo: 'FALHA', horario: '09:00' }));
  api.criarAlarme = async (_s, d) => {
    if (d.rotulo === 'FALHA') throw new Error('sem rede');
    return { ...d, id: 'srv_' + d.rotulo };
  };
  const parcial = await repo.enviarParaConta(sessao);
  checar('falha parcial: 1 subiu e 1 ficou', parcial.enviados === 1 && parcial.pendentes === 1,
    `enviados=${parcial.enviados} pendentes=${parcial.pendentes}`);
  const restantes = await repo.listar(null);
  checar('falha parcial: o que falhou continua visível no aparelho',
    restantes.length === 1 && restantes[0].rotulo === 'FALHA', `restantes=${restantes.map((a) => a.rotulo).join(',')}`);

  // ===== 8. Lista da conta + pendentes: nada duplica, nada some =====
  // O remoto tem um alarme de OUTRO aparelho; o local é o que falhou ao subir.
  api.listarAlarmes = async () => [
    { ...dados({ rotulo: 'Do outro aparelho', horario: '21:00' }), id: 'srv_OUTRO', usuario_id: 'u1', excluido: false, criado_em: '', atualizado_em: '' },
  ];
  const unificada = await repo.listar(sessao);
  checar('lista com conta: pendente local + remoto aparecem os dois', unificada.length === 2,
    `n=${unificada.length} rotulos=${unificada.map((a) => a.rotulo).join(',')}`);
  checar('lista com conta: o pendente vem primeiro (é o que o usuário reconhece)',
    unificada[0].rotulo === 'FALHA', `primeiro=${unificada[0].rotulo}`);

  // O mesmo alarme dos dois lados — POST chegou, resposta se perdeu. Sem o
  // dedupe por conteúdo ele apareceria duas vezes na lista.
  api.listarAlarmes = async () => [
    // mesmos campos do local que "subiu" no passo 7 (09:00, não 07:00)
    { ...dados({ rotulo: 'FALHA', horario: '09:00' }), id: 'srv_FALHA', usuario_id: 'u1', excluido: false, criado_em: '', atualizado_em: '' },
  ];
  const semDuplicata = await repo.listar(sessao);
  checar('lista com conta: alarme que subiu mas ficou local não duplica', semDuplicata.length === 1,
    `n=${semDuplicata.length} ids=${semDuplicata.map((a) => a.id).join(',')}`);
  checar('lista com conta: nesse caso vence a versão do servidor', semDuplicata[0].id === 'srv_FALHA');

  // ===== 9. Logout: os alarmes da conta viram do aparelho =====
  // Sem isto a tela do convidado abriria VAZIA depois do logout — o usuário
  // veria o despertador de amanhã "sumir" com o trigger ainda agendado.
  const convidado = require(path.join(alvo, 'servicos/alarmesLocal.js'));
  reset();
  const daConta = [
    { ...dados({ rotulo: 'Da conta' }), id: 'srv_1', usuario_id: 'u1', excluido: false, criado_em: '', atualizado_em: '' },
  ];
  const adotados = await convidado.adotarComoLocais(daConta);
  checar('logout: os alarmes da conta são adotados como locais', adotados === 1, `adotados=${adotados}`);
  const aposAdocao = await repo.listar(null);
  checar('logout: a tela do convidado não abre vazia', aposAdocao.length === 1 && aposAdocao[0].rotulo === 'Da conta');
  checar('logout: o alarme adotado recebe id local (o do servidor não edita sem sessão)',
    aposAdocao[0].id.startsWith('local_'), `id=${aposAdocao[0].id}`);
  checar('logout: o alarme adotado perde o usuario_id', aposAdocao[0].usuario_id === '');

  // Sair e entrar de novo não multiplica: assinatura idêntica não é adotada 2x.
  const segundaVez = await convidado.adotarComoLocais(daConta);
  checar('logout: sair e voltar não duplica a lista', segundaVez === 0 && (await repo.listar(null)).length === 1,
    `adotados=${segundaVez}`);

  // E o despertador continua agendado depois da adoção.
  const r = await agenda.sincronizarAgendaLocal(await repo.listar(null));
  checar('logout: o alarme adotado é agendado (despertador de amanhã sobrevive)',
    r.falhas === 0 && triggers().length > 0, `triggers=${triggers().length} falhas=${r.falhas}`);

  // ===== 10. O par REMOTO×REMOTO: o ciclo sair→entrar completo =====
  //
  // Este é o cenário que faltava aqui — e por isso a suíte dizia "nada duplica"
  // enquanto o app real duplicava a cada relogin. O bloco 8 compara LOCAL
  // contra REMOTO; o bloco 9 prova só `adotarComoLocais`. Nenhum dos dois
  // contém o que o produto produz: DOIS registros no servidor com o mesmo
  // conteúdo, porque o POST cria id novo e o envio antigo não consultava a
  // conta. O mock de POST era `async () => ({...d, id: 'srv_' + d.rotulo})`,
  // que NÃO realimenta `listarAlarmes` — o par era irrepresentável.
  //
  // Agora o servidor do mock PERSISTE e o POST cria id novo, como o Go.
  reset();
  const srv = [];
  let seqSrv = 0;
  api.listarAlarmes = async () => srv.filter((a) => !a.excluido);
  api.criarAlarme = async (_s, d) => {
    const a = { ...d, id: `srv_${++seqSrv}`, usuario_id: 'u1', excluido: false, criado_em: '', atualizado_em: '' };
    srv.push(a);
    return a;
  };

  // O usuário monta 2 alarmes logado; a tela gravou o cache.
  await api.criarAlarme(sessao, dados({ rotulo: 'Manhã', horario: '07:00' }));
  await api.criarAlarme(sessao, dados({ rotulo: 'Tarde', horario: '15:00' }));
  const CHAVE_CACHE = 'desperta_alarmes_cache';
  await armazem.set(CHAVE_CACHE, JSON.stringify(await api.listarAlarmes()));

  checar('ciclo: a conta começa com 2 alarmes', srv.length === 2, `conta=${srv.length}`);

  for (let ciclo = 1; ciclo <= 3; ciclo++) {
    // SAIR: adota o cache como locais (é o que `virarConvidado()` faz).
    await convidado.adotarComoLocais(JSON.parse(await armazem.get(CHAVE_CACHE)));
    // ENTRAR DE NOVO: o sheet chama `enviarParaConta`.
    const envio = await repo.enviarParaConta(sessao);
    const naConta = (await api.listarAlarmes()).length;
    const naTela = (await repo.listar(sessao)).length;
    checar(`ciclo ${ciclo}: relogin NÃO duplica na conta (conta=2, tela=2)`,
      naConta === 2 && naTela === 2,
      `conta=${naConta} tela=${naTela} enviados=${envio.enviados} jaNaConta=${envio.jaNaConta}`);
    await armazem.set(CHAVE_CACHE, JSON.stringify(await api.listarAlarmes()));
  }
  checar('ciclo: nada foi postado de novo (o POST cria id novo — reenviar é duplicar)',
    srv.length === 2, `registros=${srv.length} POSTs=${seqSrv}`);

  // Conta JÁ duplicada por uma versão anterior: o app não soma uma terceira
  // cópia, e a lista mostra uma linha só.
  reset();
  srv.length = 0;
  seqSrv = 0;
  await api.criarAlarme(sessao, dados({ rotulo: 'Repetido', horario: '06:00' }));
  await api.criarAlarme(sessao, dados({ rotulo: 'Repetido', horario: '06:00' }));
  await convidado.adotarComoLocais(await api.listarAlarmes());
  const envioDup = await repo.enviarParaConta(sessao);
  checar('conta já duplicada: o relogin não cria uma terceira cópia',
    srv.length === 2 && envioDup.enviados === 0, `registros=${srv.length} enviados=${envioDup.enviados}`);
  checar('conta já duplicada: a lista mostra uma linha só',
    (await repo.listar(sessao)).length === 1, `n=${(await repo.listar(sessao)).length}`);

  console.log(`\n>>> ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
})().catch((e) => {
  console.error('ERRO no harness:', e && e.stack ? e.stack : e);
  process.exit(3);
});
