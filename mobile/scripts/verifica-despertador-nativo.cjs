// Sonda do módulo LOCAL do despertador — mede o código NATIVO por leitura.
//
// Por que esta sonda existe: metade dos requisitos do B1-C/D e do B1-E só vive
// em Kotlin/Swift (URI do alarme do sistema, `setSound` com `USAGE_ALARM`,
// `setFullScreenIntent`, `CATEGORY_ALARM`, `AlarmKit`). Esta máquina (7 GB) NÃO
// pode compilar o app — `expo prebuild` já causou dois OOM-kill —, então o que
// dá para provar sem build é que o código-fonte contém a chamada certa, com o
// argumento certo, no lugar certo.
//
// O que esta sonda NÃO prova (e não finge provar):
//   - que o Kotlin compila;
//   - que o `AlarmKit` existe no SDK instalado;
//   - que o canal criado em runtime aponta para `content://settings/system/alarm_alert`
//     (isso é a sonda de device: `adb shell dumpsys notification --noredact`).
//
// Uso: node scripts/verifica-despertador-nativo.cjs [--raiz <dir>]
//   --raiz permite rodar contra uma CÓPIA mutada (controle negativo).
const fs = require('fs');
const path = require('path');

const raizProjeto = path.resolve(__dirname, '..');
const indiceRaiz = process.argv.indexOf('--raiz');
const raiz = indiceRaiz > 0 ? path.resolve(process.argv[indiceRaiz + 1]) : raizProjeto;

let falhas = 0;
function checar(nome, ok, detalhe) {
  console.log(`${ok ? 'OK   ' : 'FALHA'} ${nome}${detalhe ? ' — ' + detalhe : ''}`);
  if (!ok) falhas++;
}

function ler(relativo) {
  try {
    return fs.readFileSync(path.join(raiz, relativo), 'utf8');
  } catch {
    return '';
  }
}

/** Corpo de uma função/objeto, recortado para não casar padrão de outro requisito. */
function recorte(texto, inicio, fim) {
  const a = texto.indexOf(inicio);
  if (a < 0) return '';
  const b = texto.indexOf(fim, a + inicio.length);
  return b < 0 ? texto.slice(a) : texto.slice(a, b);
}

/**
 * Remove comentários — de linha (`//`) E de bloco (`/* … *\/`).
 *
 * Necessário porque este código fala sobre o que NÃO faz ("NÃO se chama
 * `setBypassDnd(true)`", "indexava o byte com `i % 16`"), e uma asserção
 * negativa ingênua casaria o próprio comentário que explica a decisão. É o mesmo
 * defeito que a sonda da QA teve ao procurar literais no arquivo inteiro.
 *
 * O bloco `/** … *\/` tem de sair TAMBÉM: a doc de um arquivo Swift costuma
 * citar o código errado para justificar o certo, e foi exatamente o que
 * aconteceu aqui (a explicação do `% 16` fazia a asserção negativa morder o
 * arquivo correto).
 */
function semComentarios(texto) {
  return texto
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split('\n')
    .map((linha) => {
      const corte = linha.indexOf('//');
      return corte >= 0 ? linha.slice(0, corte) : linha;
    })
    .join('\n');
}

const modulo = 'modules/som-do-sistema';
const kotlin = `${modulo}/android/src/main/java/expo/modules/somdosistema`;
const canais = ler(`${kotlin}/Canais.kt`);
const notificacao = ler(`${kotlin}/NotificacaoDeAlarme.kt`);
const servico = ler(`${kotlin}/SomDoAlarmeService.kt`);
const receiver = ler(`${kotlin}/AlarmeReceiver.kt`);
const registro = ler(`${kotlin}/AlarmeAgendado.kt`);
const moduloKt = ler(`${kotlin}/SomDoSistemaModule.kt`);
const manifesto = ler(`${modulo}/android/src/main/AndroidManifest.xml`);
const swift = ler(`${modulo}/ios/SomDoSistemaModule.swift`);
const pedidoSwift = ler(`${modulo}/ios/PedidoDeAlarme.swift`);
const podspec = ler(`${modulo}/ios/SomDoSistema.podspec`);
const configModulo = ler(`${modulo}/expo-module.config.json`);
const appTsx = ler('App.tsx');
const telaDesafio = ler('src/telas/TelaDesafioAlarme.tsx');
const sonsTs = ler('src/servicos/sons.ts');
const agendaTs = ler('src/servicos/agendaLocal.ts');
const nativoTs = ler('src/servicos/despertadorNativo.ts');
const wrapper = nativoTs;
const alarmeSonoro = ler('src/servicos/alarmeSonoro.ts');
const appJson = ler('app.json');

// ===== R-c1: a URI SIMBÓLICA do alarme do aparelho ======================
console.log('# R-c1 — som de alarme do APARELHO (não `res/raw`)');
checar(
  'usa RingtoneManager.getDefaultUri(TYPE_ALARM) — a simbólica',
  /RingtoneManager\.getDefaultUri\(\s*RingtoneManager\.TYPE_ALARM\s*\)/.test(canais),
);
checar(
  'NÃO guarda a URI "actual" (congelaria o som de hoje)',
  !/getActualDefaultRingtoneUri/.test(canais.replace(/[\s\S]*temAlarmePadrao[\s\S]*\}/, '')),
  'única ocorrência permitida é dentro de temAlarmePadrao',
);
checar(
  'uriDoAlarmePadrao() existe e é exposta ao JS',
  /fun uriDoAlarmePadrao\(\)/.test(canais) &&
    /AsyncFunction\("uriDoAlarmePadrao"\)/.test(moduloKt),
);
checar(
  'temAlarmePadrao() usa getActualDefaultRingtoneUri != null',
  /getActualDefaultRingtoneUri\([^)]*TYPE_ALARM\)\s*!=\s*null/.test(canais),
);

// ===== R-b: canal com USAGE_ALARM + SONIFICATION ========================
console.log('\n# R-b — o canal toca no VOLUME de despertador, não no de notificação');
const trechoSetSound = recorte(canais, 'setSound(', '\n');
checar(
  'setSound(uri, AudioAttributes(USAGE_ALARM, CONTENT_TYPE_SONIFICATION))',
  /setSound\([^)]*atributosDeAlarme\(\)\)/.test(semComentarios(canais)) &&
    /setUsage\(AudioAttributes\.USAGE_ALARM\)/.test(semComentarios(canais)) &&
    /setContentType\(AudioAttributes\.CONTENT_TYPE_SONIFICATION\)/.test(semComentarios(canais)),
  trechoSetSound.slice(0, 90).trim(),
);
checar(
  'o canal é IMPORTANCE_HIGH',
  /IMPORTANCE_HIGH/.test(canais),
);
checar(
  'ID de canal versionado (`-v3`) — canal é imutável',
  /ID_SISTEMA\s*=\s*"desperta-alarme-sistema-v3"/.test(canais) &&
    /"desperta-alarme-v3-\$nomeArquivo"/.test(canais),
);
checar(
  'NÃO promete bypassDnd (o AOSP sobrescreve em app sem acesso a DND)',
  !/setBypassDnd\s*\(\s*true\s*\)/.test(semComentarios(canais)),
  'a armadilha do card: quem fura "só alarmes" é USAGE_ALARM',
);
checar(
  'remove canais de versões antigas (migração), mantendo os `-v3`',
  /removerAntigos/.test(canais) && /contains\("-v3"\)/.test(canais),
);

// ===== R-c: tela cheia =================================================
console.log('\n# R-c — o disparo abre em TELA CHEIA (não é heads-up de gaveta)');
checar(
  'setFullScreenIntent(pendingIntent, true) no builder',
  /setFullScreenIntent\([^,]+,\s*true\)/.test(semComentarios(notificacao)),
);
checar(
  'category = Notification.CATEGORY_ALARM (o que ZenModeFiltering.isAlarm lê)',
  /setCategory\(\s*Notification\.CATEGORY_ALARM\s*\)/.test(notificacao),
);
checar(
  'checa canUseFullScreenIntent() antes (Android 14+ nega sem erro)',
  /canUseFullScreenIntent\(\)/.test(notificacao),
);
checar(
  'USE_FULL_SCREEN_INTENT declarada no manifesto do módulo',
  /android\.permission\.USE_FULL_SCREEN_INTENT/.test(manifesto),
);
checar(
  'notificação é ongoing e não auto-dismiss (despertador não some sozinho)',
  /setOngoing\(true\)/.test(notificacao) && /setAutoCancel\(false\)/.test(notificacao),
);

// ===== loop com o app MORTO ===========================================
console.log('\n# loop — o som sobrevive ao processo morto (foreground service)');
checar(
  'serviço `mediaPlayback` declarado no manifesto',
  /foregroundServiceType="mediaPlayback"/.test(manifesto) &&
    /SomDoAlarmeService/.test(manifesto),
);
checar(
  'startForeground(..., FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)',
  /FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK/.test(servico) && /startForeground\(/.test(servico),
);
checar(
  'MediaPlayer com isLooping = true e USAGE_ALARM',
  /isLooping\s*=\s*true/.test(servico) && /USAGE_ALARM/.test(servico),
);
checar(
  'permissões FOREGROUND_SERVICE + MEDIA_PLAYBACK + WAKE_LOCK declaradas',
  /android\.permission\.FOREGROUND_SERVICE"/.test(manifesto) &&
    /FOREGROUND_SERVICE_MEDIA_PLAYBACK/.test(manifesto) &&
    /android\.permission\.WAKE_LOCK/.test(manifesto),
);
checar(
  'parar() libera o MediaPlayer (não deixa som depois de desligar)',
  /fun pararPlayer\(\)/.test(servico) && /release\(\)/.test(servico),
);

// ===== agendamento exato + re-arme ====================================
console.log('\n# agendamento — acorda o aparelho e se re-arma para amanhã');
checar(
  'setAlarmClock (isento de SCHEDULE_EXACT_ALARM e acorda do Doze)',
  /setAlarmClock\(/.test(receiver),
);
checar(
  'o receiver RE-ARMA a próxima ocorrência depois de tocar',
  /proximaOcorrencia\(/.test(receiver) && /agendar\(context,\s*atualizado\)/.test(receiver),
);
checar(
  're-arma no BOOT_COMPLETED (o AlarmManager esquece tudo ao reiniciar)',
  /ACTION_BOOT_COMPLETED/.test(receiver) && /reagendarTudo\(/.test(receiver),
);
checar(
  'registro em disco com commit() (sobrevive ao processo frio)',
  /\.commit\(\)/.test(registro),
);
checar(
  'próxima ocorrência comparada no fuso local do aparelho',
  /Calendar\.getInstance\(\)/.test(registro) && /DAY_OF_WEEK/.test(registro),
);

// ===== JS: sentinela estável ==========================================
console.log('\n# JS — sentinela ESTÁVEL no banco (nunca o content://)');
checar(
  "sons.ts declara { id: 'system_alarm', arquivo: null }",
  /id:\s*'system_alarm'/.test(sonsTs) && /arquivo:\s*null/.test(sonsTs),
);
checar(
  'system_alarm NÃO mapeia para nenhum .wav do bundle em ARQUIVO_DOS_SONS',
  (() => {
    const bloco = recorte(sonsTs, 'export const ARQUIVO_DOS_SONS', '};');
    return bloco.length > 0 && !/system_alarm/.test(bloco);
  })(),
);
checar(
  "id legado 'system_default' continua resolvendo (alarme já gravado)",
  /system_default:\s*'system_alarm'/.test(sonsTs) && /normalizarAudio/.test(sonsTs),
);
checar(
  'canal NOVO `-v3` (canal é imutável: id antigo não corrigiria ninguém)',
  /desperta-alarme-sistema-v3/.test(sonsTs) && /desperta-alarme-v3-/.test(sonsTs),
);
checar(
  'o id do canal no JS é o MESMO que o Kotlin cria',
  (() => {
    const noJs = (sonsTs.match(/desperta-alarme-[a-z0-9-]*v3[a-z0-9-]*/g) || [])
      .map((s) => s.replace(/-padrao$|-bipe$|-suave$/, ''));
    const noKt = canais.match(/desperta-alarme-[a-z0-9-]*v3[a-z0-9-]*/g) || [];
    const vistos = new Set(noKt);
    return noJs.length > 0 && noJs.every((id) => vistos.has(id) || id.startsWith('desperta-alarme-v3'));
  })(),
  'literal divergente = canal criado num id e procurado em outro',
);
checar(
  'system_alarm guarda o TIPO, não a URI (o content:// muda quando o usuário troca o som)',
  /somTipo:\s*'sistema',\s*somValor:\s*null/.test(agendaTs),
);
checar(
  'o som do sistema não é congelado em `somDoConteudo`',
  /if\s*\(!som\s*\|\|\s*!som\.arquivo\)\s*\{\s*return undefined/.test(sonsTs.replace(/\s+/g, ' ').replace(/ \/\/[^\n]*/g, '') ) ||
    /!som\.arquivo/.test(sonsTs),
);

// ===== dono único ====================================================
console.log('\n# UM dono por plataforma (nunca dois alarmes para o mesmo horário)');
checar(
  'o sync desvia para o nativo antes de agendar notificação',
  /if\s*\(donoDoAgendamento\(\)\s*===\s*'nativo'\)\s*\{\s*return\s+sincronizarNoNativo\(/.test(agendaTs),
);
checar(
  'App.tsx passa `somPeloNativo` ao iniciar o som (dois players = dois toques)',
  /iniciarSomDoAlarme\(\s*resolvido\.alarme\.audio,\s*donoDoAgendamento\(\)\s*===\s*'nativo'/.test(ler('App.tsx')),
);
checar(
  'alarmeSonoro NÃO cria player quando o som é do nativo',
  /if\s*\(somPeloNativo\)/.test(alarmeSonoro) && /liberarPlayer\(\)/.test(alarmeSonoro),
);
checar(
  'a tela de desafio espelha o mesmo dono (não duplica o áudio)',
  /donoDoAgendamento\(\)\s*===\s*'nativo'/.test(ler('src/telas/TelaDesafioAlarme.tsx')),
);

// ===== iOS / AlarmKit =================================================
//
// Este bloco é do card B1-E. Numa árvore sem o alvo `ios/` (braço só de
// Android), as asserções são PULADAS com o motivo escrito — o padrão que a
// suíte já usa para dependência ausente. Pular em silêncio é que não pode: vira
// "verde por omissão".
if (!fs.existsSync(path.join(raiz, `${modulo}/ios`))) {
  console.log(
    '\n# iOS — AlarmKit: PULADO (o alvo ios/ não existe nesta árvore; é o card B1-E)',
  );
} else {
console.log('\n# iOS — AlarmKit (26+) com o toque próprio como limite honesto (≤25)');
checar(
  'importa AlarmKit sob canImport (compila com SDK antigo)',
  /#if canImport\(AlarmKit\)/.test(swift) && /import AlarmKit/.test(swift),
);
checar(
  'usa AlarmManager.shared.schedule(id:configuration:)',
  /AlarmManager\.shared\.schedule\(id:\s*id,\s*configuration:/.test(swift),
);
checar(
  'AlarmConfiguration.alarm(schedule:attributes:...:sound:)',
  /AlarmConfiguration<[^>]*>\.alarm\(/.test(swift) && /sound:\s*som/.test(swift),
);
// O `title` do alerta é `LocalizedStringResource`, que NÃO aceita `String` de
// runtime (só literal) — e os dois inicializadores têm disponibilidade
// diferente: o sem `stopButton` é 26.1+, o com `stopButton` é 26.0 e
// deprecado. Usar só o novo quebra o build em 26.0; usar só o antigo enche o
// build de aviso de deprecação. A sonda cobra o par `#available(26.1)`.
checar(
  'title vira LocalizedStringResource (String de runtime não converte)',
  /LocalizedStringResource\(stringLiteral:/.test(swift),
  /Alert\(title:\s*pedido\.titulo/.test(swift)
    ? 'passa `String` direto em `title:` — não compila (LocalizedStringResource só aceita literal)'
    : '',
);
checar(
  'cobre a disponibilidade 26.0 × 26.1 do inicializador do Alert',
  /#available\(iOS 26\.1, \*\)/.test(swift) && /stopButton:/.test(swift),
  /#available\(iOS 26\.1, \*\)/.test(swift)
    ? ''
    : 'usa só um dos inicializadores: ou não compila em 26.0, ou avisa deprecação em todo build',
);
checar(
  'o som NÃO é opcional (AlertSound = .default, não nil)',
  /let som:\s*AlertConfiguration\.AlertSound\s*=/.test(semComentarios(swift)),
  /AlertSound\?/.test(semComentarios(swift))
    ? 'declara `AlertSound?` — a API pede o tipo não-opcional (`sound: AlertSound = .default`)'
    : '',
);
checar(
  'pede autorização (requestAuthorization) e reporta o estado',
  /requestAuthorization\(\)/.test(swift) && /authorizationState/.test(swift),
);
checar(
  'agenda RELATIVA (hora de parede), não fixa — DST não erra o alarme',
  /Alarm\.Schedule\.relative\(/.test(swift) && /Recurrence/.test(swift),
);
checar(
  'usa .weekly(dias) quando há dias e .never quando é único',
  /\.weekly\(/.test(swift) && /\.never/.test(swift),
);
checar(
  'id do AlarmKit é DERIVADO do alarme (reagendar sobrescreve, não duplica)',
  /static func idNoSistema\(de alarmeId: String\) -> UUID\?/.test(pedidoSwift),
);
// A derivação TEM de ser injetiva. A versão anterior "dobrava" o hash em 16
// bytes com `i % 16`, e medido: "a"/"b"/"c" davam o MESMO UUID e
// "alm_0"/"alm_1" colidiam em 199.754 de 200.000 casos — dois alarmes com o
// mesmo UUID no AlarmKit não são dois alarmes (um substitui o outro).
//
// Cobra o USO do hash, não a sua presença: um `SHA256.hash(...)` calculado e
// jogado fora passaria numa asserção que só procura a chamada.
//
// Sem comentários: a doc do próprio arquivo CITA a versão antiga (`i % 16`) para
// explicar por que ela estava errada, e uma asserção negativa ingênua casaria o
// comentário. É o mesmo defeito que a sonda da QA teve ao procurar literais no
// arquivo inteiro.
const pedidoSwiftSemComentarios = semComentarios(pedidoSwift);
const idComHash =
  /SHA256\.hash\(data:/.test(pedidoSwiftSemComentarios) &&
  /Array\(digestor\)|= Array\(/.test(pedidoSwiftSemComentarios) &&
  !/% 16/.test(pedidoSwiftSemComentarios);
checar(
  'a derivação do id usa hash criptográfico (ids curtos não colidem)',
  idComHash,
  idComHash
    ? ''
    : 'o id não é derivado de hash criptográfico: ids curtos colidem e um alarme sobrescreve o outro',
);
checar(
  'a derivação do id é protegida por canImport(CryptoKit)',
  /#if canImport\(CryptoKit\)/.test(pedidoSwift) && /import CryptoKit/.test(pedidoSwift),
);
checar(
  'declara o teto de 30 s do UNNotificationSound para a UI',
  /maxDuracaoDoToque/.test(swift) && /30\.0/.test(swift),
);
checar(
  'declara que sem criticalAlert o silencioso ganha (≤ 25)',
  /furaModoSilenciosoSemAlarmKit/.test(swift),
);
checar(
  'podspec linka AlarmKit/ActivityKit como WEAK (SDK antigo não quebra)',
  /weak_frameworks/.test(podspec) && /AlarmKit/.test(podspec),
);
checar(
  'NSAlarmKitUsageDescription no app.json (sem ela o iOS não agenda nada)',
  /NSAlarmKitUsageDescription/.test(appJson),
  appJson.includes('NSAlarmKitUsageDescription')
    ? ''
    : 'AUSENTE — o build do iOS vai falhar em agendar; ver o relatório',
);
}

// ===== a COSTURA entre o Swift e o wrapper JS ===========================
//
// Este bloco existe porque o gate ficou VERDE com o iOS quebrado. As asserções
// acima olham o Swift (o `AlarmKit` está lá?) e as de baixo olham o wrapper (ele
// usa `requireOptional`?), mas nenhuma olhava a COSTURA — e era ali que estava o
// defeito: o Swift expõe `alarmesAgendados`/`agendarAlarme`, e o wrapper
// descartava o módulo inteiro no iOS porque procurava `agendar`, que só o alvo
// Android tem. Com o módulo descartado, `donoDoAgendamento()` respondia
// `'notificacao'` e o AlarmKit NUNCA era chamado — um despertador de 30 s que
// não fura o silencioso, com o framework compilado e autorizado.
//
// Lição de sonda: para cada par (função que o nativo expõe × função que o JS
// chama) tem de existir uma asserção. O nome `agendar` vs `agendarAlarme` é
// exatamente o tipo de divergência que nenhuma das duas pontas revela sozinha.
if (fs.existsSync(path.join(raiz, `${modulo}/ios`))) {
  console.log('\n# a COSTURA: o wrapper JS enxerga o que o Swift expõe');
  const expostasNoSwift = new Set(
    (swift.match(/(?:AsyncFunction|Function|Constant)\("([a-zA-Z]+)"\)/g) || [])
      .map((s) => s.replace(/.*\("([a-zA-Z]+)"\).*/, '$1')),
  );
  // Toda função do iOS que o wrapper chama tem de existir no Swift, e vice-versa
  // para as que importam. O contrato é a lista `ModuloNativo` do wrapper.
  const chamadasNoIos = [
    'alarmeKitDisponivel',
    'pedirAutorizacaoDeAlarme',
    'estadoDaAutorizacao',
    'agendarAlarme',
    'cancelarAlarme',
    'cancelarTudo',
    'alarmesAgendados',
  ];
  const ausentes = chamadasNoIos.filter((nome) => !expostasNoSwift.has(nome));
  checar(
    'toda função que o wrapper chama no iOS existe no Swift',
    ausentes.length === 0,
    ausentes.length === 0 ? '' : `ausentes no Swift: ${ausentes.join(', ')}`,
  );
  // A armadilha: exigir `agendar` (nome só do Android) descarta o módulo no iOS.
  const guardaCorreto =
    /typeof\s+m\.alarmeKitDisponivel\s*===\s*'function'/.test(wrapper) ||
    /reconhecivel\(candidato/.test(wrapper);
  const guardaAndroidEmTodaPlataforma = /typeof\s+candidato\.agendar\s*===\s*'function'/.test(wrapper);
  checar(
    'o wrapper reconhece o módulo no iOS por um método que o iOS TEM',
    guardaCorreto && !guardaAndroidEmTodaPlataforma,
    guardaAndroidEmTodaPlataforma
      ? 'usa `agendar` (Android) para reconhecer o módulo em TODA plataforma — em iOS o módulo é descartado'
      : '',
  );
}

// ===== o campo que o JS manda tem de existir no Record do Swift =========
//
// Medido por LEITURA dos dois lados: `agendaLocal` manda um objeto com
// `somTipo`/`somValor`, e o `Record` do Swift declara os campos que consegue ler.
// Um campo ausente não lança — vira o valor DEFAULT do `@Field`, e o alarme toca
// com o som errado em silêncio. É o mesmo modo de falha do `setSound` que cai em
// `DEFAULT_NOTIFICATION_URI` sem erro.
//
// Só os campos que o iOS CONSOME entram na lista: `canalId`, `criarCanal` e
// `nomeCanal` são de CANAL do Android e não têm equivalente no iOS (o AlarmKit
// não usa canal). Cobrar todos os campos do `PedidoNativo` acusaria esses três
// para sempre — vermelho por desenho, que é o jeito mais rápido de todo mundo
// aprender a ignorar a sonda.
if (fs.existsSync(path.join(raiz, `${modulo}/ios`))) {
  console.log('\n# o PEDIDO que o JS manda cabe no Record do Swift');
  const pedidoSwift = ler(`${modulo}/ios/PedidoDeAlarme.swift`);
  const camposDoSwift = new Set(
    (pedidoSwift.match(/@Field\s+var\s+(\w+)/g) || [])
      .map((s) => s.replace(/@Field\s+var\s+(\w+).*/, '$1')),
  );
  // Campos do pedido que o alvo iOS realmente lê (ver `SomDoSistemaModule.agendar`).
  const consumidosPeloIos = ['alarmeId', 'horario', 'dias', 'titulo', 'somTipo', 'somValor'];
  // E eles têm de EXISTIR na interface que o JS envia — senão o Swift lê default.
  const blocoPedido = recorte(wrapper, 'interface PedidoNativo', '}');
  const camposDoJs = new Set([...blocoPedido.matchAll(/^\s*(\w+)\??:/gm)].map((m) => m[1]));

  const semDestino = consumidosPeloIos.filter((c) => !camposDoSwift.has(c));
  checar(
    'o Record do Swift declara todo campo que o iOS consome',
    semDestino.length === 0,
    semDestino.length === 0
      ? ''
      : `ausentes no Swift (viram default silencioso): ${semDestino.join(', ')}`,
  );

  const naoEnviados = consumidosPeloIos.filter((c) => !camposDoJs.has(c));
  checar(
    'o JS envia todo campo que o Record do Swift declara como consumido',
    naoEnviados.length === 0,
    naoEnviados.length === 0 ? '' : `o JS não envia: ${naoEnviados.join(', ')}`,
  );
}

// ===== o módulo declara seus alvos ===================================
console.log('\n# o módulo declara os alvos que existem nesta árvore');
checar(
  'expo-module.config.json declara platforms cobrindo os alvos presentes',
  (() => {
    try {
      const cfg = JSON.parse(configModulo);
      if (!Array.isArray(cfg.platforms) || !cfg.platforms.includes('android')) {
        return false;
      }
      // O alvo iOS é do card B1-E e pode NÃO existir nesta árvore (braço só de
      // Android). Exigir `ios` aqui acoplaria o aceite do B1-C/D ao outro card:
      // o Android ficaria vermelho por um arquivo que não é dele. Se o alvo
      // existe, ele tem de estar declarado — isso sim é cobrado.
      const alvoIosExiste = fs.existsSync(path.join(raiz, `${modulo}/ios`));
      return alvoIosExiste ? cfg.platforms.includes('ios') : true;
    } catch {
      return false;
    }
  })(),
  configModulo.slice(0, 80).replace(/\s+/g, ' '),
);
checar(
  'registro no módulo Kotlin: Name("SomDoSistema")',
  /Name\("SomDoSistema"\)/.test(moduloKt),
  moduloKt ? '' : `SomDoSistemaModule.kt não encontrado em ${kotlin}`,
);
if (fs.existsSync(path.join(raiz, `${modulo}/ios`))) {
  checar(
    'registro no módulo Swift: Name("SomDoSistema")',
    /Name\("SomDoSistema"\)/.test(swift),
  );
}
checar(
  'o wrapper JS carrega o módulo com requireOptional (não derruba o import)',
  /requireOptionalNativeModule/.test(ler(`${modulo}/src/SomDoSistemaModule.ts`)) &&
    /require\(/.test(nativoTs),
);

console.log(`\n>>> ${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
