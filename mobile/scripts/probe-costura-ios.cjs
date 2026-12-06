// Sonda COMPORTAMENTAL da costura wrapper JS ↔ módulo nativo no iOS.
//
// POR QUE ELA EXISTE
//
// O gate `verifica-despertador-nativo.cjs` ficou VERDE com o iOS quebrado. Ele
// olhava o Swift (o `AlarmKit` está lá?) e olhava o wrapper (usa
// `requireOptional`?), mas nenhuma asserção ligava as duas pontas. O defeito:
// o Swift expõe `alarmeKitDisponivel`/`agendarAlarme`, e o wrapper descartava o
// módulo inteiro no iOS porque procurava `agendar` — nome que só o alvo Android
// tem. Resultado: `donoDoAgendamento()` respondia `'notificacao'` e o AlarmKit
// NUNCA era chamado, mesmo compilado, linkado e autorizado. Sintoma visível: o
// despertador continua sendo o toque de 30 s que o silencioso vence.
//
// O que esta sonda prova, por COMPORTAMENTO (não por regex): carrega o wrapper
// compilado, injeta um módulo com a SUPERFÍCIE REAL do Swift e mede o que o
// wrapper decide. Regex não pega isso — o nome `agendar` existe no arquivo de
// qualquer jeito, como chamada ao Android.
//
// Uso: node scripts/probe-costura-ios.cjs <dir-do-build>
//   <dir-do-build> precisa conter `despertadorNativo.js` e um diretório
//   `modules/som-do-sistema` irmão dois níveis acima — o mesmo layout que
//   `verificar.cjs` monta em `$saida/app`.
const Module = require('module');
const path = require('path');

const alvo = process.argv[2];
if (!alvo) {
  console.error('uso: node probe-costura-ios.cjs <dir-do-build>');
  process.exit(2);
}
if (!require('fs').existsSync(path.join(alvo, 'servicos/despertadorNativo.js'))) {
  console.error(`PULADO: ${path.join(alvo, 'servicos/despertadorNativo.js')} não existe`);
  process.exit(2);
}

let falhas = 0;
function checar(nome, ok, detalhe) {
  console.log(`${ok ? 'OK   ' : 'FALHA'} ${nome}${detalhe ? ' — ' + detalhe : ''}`);
  if (!ok) falhas++;
}

/**
 * Superfície REAL do `SomDoSistemaModule.swift` (iOS). Copiada da fonte, com os
 * nomes que o Expo expõe ao JS. Não é um mock "do que o wrapper espera": é o
 * que o Swift de fato declara — é essa diferença que a sonda precisa ver.
 */
function moduloIosReal() {
  return {
    plataforma: () => 'ios',
    versaoMaiorDoSO: () => 26,
    alarmeKitDisponivel: () => true,
    pedirAutorizacaoDeAlarme: async () => 'autorizado',
    estadoDaAutorizacao: async () => 'autorizado',
    agendarAlarme: async () => true,
    cancelarAlarme: async () => true,
    cancelarTudo: async () => true,
    alarmesAgendados: async () => [],
    maxDuracaoDoToque: 30.0,
    furaModoSilenciosoSemAlarmKit: false,
  };
}

/** Superfície REAL do `SomDoSistemaModule.kt` (Android) — o contraste. */
function moduloAndroidReal() {
  return {
    plataforma: () => 'android',
    versaoMaiorDoSO: () => 34,
    podeAbrirEmTelaCheia: () => true,
    abrirAjusteDeTelaCheia: async () => true,
    agendar: async () => 1700000000000,
    cancelar: async () => true,
    cancelarTudo: async () => true,
    reagendarTudo: async () => 0,
    proximoDisparo: async () => null,
    alarmeTocandoAgora: async () => null,
    pararSom: async () => true,
    volumeDeAlarme: () => 7,
    podeAgendarExato: () => true,
    proximaOcorrenciaDe: () => 1700000000000,
    fusoLocal: () => 'America/Sao_Paulo',
    uriDoAlarmePadrao: async () => 'content://settings/system/alarm_alert',
    temAlarmePadrao: async () => true,
    criarCanalDeAlarme: async () => true,
    canalDoSistema: () => 'desperta-alarme-sistema-v3',
    canalDoArquivo: () => 'desperta-alarme-v3-pipe',
    removerCanaisAntigos: async () => [],
  };
}

/**
 * Carrega o wrapper com `Platform.OS` e o módulo nativo injetados.
 *
 * O `require` do wrapper é dinâmico (`require('../../modules/som-do-sistema')`)
 * E PREGUIÇOSO: ele roda na primeira chamada (`moduloDisponivel()`,
 * `donoDoAgendamento()`…), não no `require` do wrapper. Por isso o gancho em
 * `Module._load` NÃO pode ser desfeito quando esta função retorna — ele tem de
 * continuar instalado enquanto o cenário roda. Daí o `restaurar()` devolvido
 * junto: desfazer cedo demais faz o `require` preguiçoso cair no `catch` e a
 * sonda acusar "módulo ausente" num ambiente correto (foi o primeiro erro desta
 * sonda, e ele mentia na direção oposta à do defeito real).
 */
function carregarCom(plataforma, modulo) {
  const caminhoWrapper = path.join(alvo, 'servicos/despertadorNativo.js');
  const original = Module._load;
  Module._load = function (pedido, pai, isMain) {
    if (pedido === 'react-native') {
      return { Platform: { OS: plataforma } };
    }
    if (pedido.includes('som-do-sistema')) {
      return { default: modulo };
    }
    return original.apply(this, arguments);
  };
  // Cache-bust: cada cenário precisa de um módulo limpo, senão `carregado`
  // fica `true` do cenário anterior e a plataforma não é reavaliada.
  delete require.cache[require.resolve(caminhoWrapper)];
  const wrapper = require(caminhoWrapper);
  return { wrapper, restaurar: () => { Module._load = original; } };
}

const pedido = {
  alarmeId: 'alm_1',
  horario: '07:00',
  dias: [],
  canalId: 'desperta-alarme-sistema-v3',
  somTipo: 'sistema',
  somValor: null,
  titulo: '07:00 · Acordar',
  corpo: 'Toque para desligar',
};

/** Roda um cenário com o gancho ativo e sempre o desfaz no fim. */
async function cenario(nome, plataforma, modulo, corpo) {
  console.log(nome);
  const { wrapper, restaurar } = carregarCom(plataforma, modulo);
  try {
    await corpo(wrapper);
  } finally {
    restaurar();
  }
}

(async () => {
  // ---------- iOS 26+: o módulo TEM de ser reconhecido ----------
  await cenario('# iOS 26 — o wrapper enxerga o módulo do AlarmKit', 'ios', moduloIosReal(), async (d) => {
    checar(
      'moduloDisponivel() reconhece o módulo no iOS',
      d.moduloDisponivel() === true,
      `resultado: ${d.moduloDisponivel()}`,
    );
    checar(
      "donoDoAgendamento() responde 'nativo' (AlarmKit é o dono)",
      d.donoDoAgendamento() === 'nativo',
      `resultado: '${d.donoDoAgendamento()}'`,
    );
    checar(
      'agendarNoNativo() chega ao AlarmKit e devolve true',
      (await d.agendarNoNativo(pedido)) === true,
    );
    const cap = await d.capacidades();
    checar(
      'capacidades().alarmeKit reflete o Swift (true)',
      cap.alarmeKit === true,
      `alarmeKit=${cap.alarmeKit} autorizacao=${cap.autorizacao}`,
    );
    checar(
      'capacidades().furaSilencioso só é true com AlarmKit',
      cap.furaSilencioso === true,
    );
  });

  // ---------- iOS ≤ 25: o módulo não existe ⇒ notificação ----------
  await cenario('\n# iOS ≤ 25 — sem módulo, cai no caminho de notificação', 'ios', null, async (d) => {
    checar('sem módulo: donoDoAgendamento() = notificacao', d.donoDoAgendamento() === 'notificacao');
    checar('sem módulo: agendarNoNativo() = false', (await d.agendarNoNativo(pedido)) === false);
  });

  // ---------- Android: o caminho nativo continua funcionando ----------
  await cenario('\n# Android — o alvo Kotlin não regrediu com a mudança do iOS', 'android', moduloAndroidReal(), async (d) => {
    checar('Android: moduloDisponivel() = true', d.moduloDisponivel() === true);
    checar("Android: donoDoAgendamento() = 'nativo'", d.donoDoAgendamento() === 'nativo');
    checar('Android: agendarNoNativo() = true', (await d.agendarNoNativo(pedido)) === true);
  });

  console.log(falhas === 0 ? '\n>>> 0 falha(s)' : `\n>>> ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
})();
