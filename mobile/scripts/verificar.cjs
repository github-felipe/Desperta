// Verifica o app mobile de ponta a ponta, sem device:
//   1. compila o TypeScript do app (o mesmo código que roda no aparelho)
//   2. roda o gerador de desafios contra um parser independente
//   3. roda a lógica de agenda/soneca contra mocks de expo-notifications
//   4. confere o tema (contraste WCAG) — verifica-contraste.mjs
//   4b. confere que os sons chegam a res/raw — OPT-IN, precisa de `expo prebuild`
//   5. confere que as permissões Android chegam ao manifesto gerado
//
// Uso: node scripts/verificar.cjs
// Sai com 1 se qualquer etapa falhar.
//
// O passo 4b é a ÚNICA etapa que compila nativo: `expo prebuild` consome mais de
// 1 GB de RSS e já causou OOM-kill duplo nesta máquina de 7 GB (Hermes + daemon
// Java morreram). Por isso ele é opt-in explícito:
//
//   VERIFICAR_PREBUILD=1 node scripts/verificar.cjs   # num PC com memória
//
// Sem a variável o passo não roda e aparece como PULADO no relatório, com a
// contagem separada das falhas. Portão que se auto-pula com exit 0 em silêncio
// é portão falso: aqui o pulo é visível e contado.
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const raiz = path.resolve(__dirname, '..');
const saida = fs.mkdtempSync(path.join(os.tmpdir(), 'desperta-verifica-'));

// Etapas puladas de propósito (não rodaram por falta de ambiente/dependência).
// Ficam separadas das falhas no relatório final: skip visível, nunca verde mudo.
// Declarado ANTES de `rodar()` porque o corpo dela já empurra para cá.
const pulados = [];

function rodar(titulo, comando, args, opcoes = {}) {
  process.stdout.write(`\n=== ${titulo} ===\n`);
  try {
    const saida = execFileSync(comando, args, {
      cwd: opcoes.cwd ?? raiz,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
      env: opcoes.ambiente ? { ...process.env, ...opcoes.ambiente } : process.env,
    });
    if (saida.trim()) console.log(saida.trim());
    return true;
  } catch (e) {
    if (e.stdout) console.log(e.stdout.trim());
    if (e.stderr) console.error(e.stderr.trim());
    // exit 3 = NÃO FOI POSSÍVEL PROVAR (falta android.jar/kotlinc, por exemplo).
    // Tratar como falha acusa defeito onde não há; tratar como sucesso seria o
    // verde por omissão. Vira PULADO explícito, contado no rodapé.
    if (e.status === 3) {
      pulados.push(titulo);
      console.log(`PULADO ${titulo}: dependência ausente (exit 3) — não conta como verde`);
      return true;
    }
    console.error(`--- FALHOU: ${titulo}`);
    return false;
  }
}

let ok = true;

// 1. Compila os módulos que os harnesses importam. Sem isso eles não rodam —
//    `node --experimental-strip-types` não resolve os imports sem extensão que
//    o bundler do Expo aceita (ex.: `import { T } from '../tipos'`).
ok = rodar('Compilando TypeScript das camadas de lógica', 'npx', [
  'tsc',
  'src/servicos/agendaLocal.ts',
  // `despertadorNativo.ts` entra no build porque a sonda da COSTURA
  // (`probe-costura-ios.cjs`) carrega o wrapper compilado e mede por
  // COMPORTAMENTO quem agenda em cada plataforma. Sem ele no build, a sonda não
  // tem o que carregar e o iOS ficaria sem prova nenhuma.
  'src/servicos/despertadorNativo.ts',
  // `alarmeSonoro.ts` + `sons.ts` entram no build: a sonda do despertador
  // (`verifica-som-do-alarme.cjs`) precisa do dono do som e do catálogo de
  // arquivos para medir "o som escolhido toca no disparo".
  'src/servicos/alarmeSonoro.ts',
  'src/servicos/sons.ts',
  'src/servicos/armazenamento.ts',
  'src/servicos/alarmesLocal.ts',
  'src/servicos/repositorioAlarmes.ts',
  'src/servicos/resolverAlarme.ts',
  'src/api/alarmes.ts',
  'src/utils/formatar.ts',
  'src/utils/listaAlarmes.ts',
  'src/desafios/gerador.ts',
  'src/tipos.ts',
  '--ignoreConfig',
  '--outDir', saida,
  '--module', 'commonjs',
  '--target', 'es2022',
  '--skipLibCheck',
], {}) && ok;

// 2. Gerador: 27 combinações x 60k amostras, cada tipo reavaliado por um parser
//    independente. Pega identidade (2x−7=2x−7), resposta inconsistente e
//    questão impossível.
ok = rodar('Gerador de desafios', 'node', [
  'scripts/verifica-gerador.cjs',
  path.join(saida, 'desafios/gerador.js'),
]) && ok;

// 3. Agenda/soneca: mocks de expo-notifications e AsyncStorage.
ok = rodar('Agenda local e limite de sonecas', 'node', [
  'scripts/harness-agenda.cjs',
  saida,
]) && ok;

// 3a. Modo convidado: alarme agenda e toca sem sessão nenhuma; migração
//     explícita sobe os locais sem perder o que falha.
ok = rodar('Modo convidado (agendar sem sessão)', 'node', [
  'scripts/harness-convidado.cjs',
  saida,
]) && ok;

// 3b. Mutação otimista da lista: rollback cirúrgico do Switch (R5).
ok = rodar('Rollback otimista da lista de alarmes', 'node', [
  'scripts/harness-lista.cjs',
  saida,
]) && ok;

// 3c. Invariantes de acessibilidade que `grep -c` não prova: todo stepper com
//     valor tem ações, todo erro é anunciado no iOS, Dynamic Type nunca é
//     desligado.
ok = rodar('Acessibilidade (steppers, anúncio de erro, Dynamic Type)', 'node', [
  'scripts/verifica-a11y.cjs',
]) && ok;

// 3d. Primeiro frame do convidado (card F12). Precisa do App compilado com JSX e
//     de `react-test-renderer`; sem ele a sonda sai com 0 e imprime PULADO —
//     não vale quebrar a suíte por uma dependência de sonda.
const buildApp = path.join(saida, 'app');
process.stdout.write('\n=== Compilando o App para as sondas de render ===\n');
let buildOk = false;
try {
  execFileSync('npx', [
    'tsc', 'App.tsx', '--ignoreConfig', '--outDir', buildApp,
    '--module', 'commonjs', '--target', 'es2022', '--jsx', 'react-jsx',
    '--skipLibCheck', '--esModuleInterop', '--allowSyntheticDefaultImports',
  ], { cwd: raiz, stdio: ['ignore', 'pipe', 'pipe'] });
  // Os .wav são assets do bundler; o node tentaria interpretá-los como JS.
  const sons = path.join(buildApp, 'assets', 'sons');
  fs.mkdirSync(sons, { recursive: true });
  for (const f of ['padrao.wav', 'bipe.wav', 'suave.wav']) {
    fs.writeFileSync(path.join(sons, f), '');
  }
  buildOk = true;
} catch (e) {
  console.error('não foi possível compilar App.tsx para as sondas de render');
  if (e.stderr) console.error(String(e.stderr).slice(0, 500));
  ok = false;
}

if (buildOk) {
  ok = rodar('Primeiro frame do convidado', 'node', [
    'scripts/probe-frame1.cjs', buildApp,
  ]) && ok;

  // 3d-bis. DESPERTADOR de verdade (card B1-B): o som ESCOLHIDO chega ao
  //     trigger, o canal toca no volume de alarme, e o som contínuo nasce no
  //     disparo — sem toque na tela. Medido POR COMPORTAMENTO: a sonda da QA
  //     mede por regex e dá FALHA em código correto (ver o cabeçalho de
  //     `scripts/verifica-som-do-alarme.cjs`).
  ok = rodar('Despertador: som escolhido, canal de alarme e loop no disparo', 'node', [
    'scripts/verifica-som-do-alarme.cjs', saida, buildApp,
  ]) && ok;

  // 3e. O rótulo do sheet no relogin, lido no RENDER (card F9). O harness mede
  //     `contarPendentesPara`, e essa função sempre deu a resposta certa — o
  //     defeito estava uma camada acima, no componente que escolhia a contagem.
  ok = rodar('Rótulo do sheet: convidado × relogin', 'node', [
    'scripts/probe-rotulo-sheet.cjs', buildApp,
  ]) && ok;

  // 3f. Troca de conta no mesmo aparelho: o rótulo é conservador (não sabe o
  //     destino), mas o ENVIO não pode depender dele. É a borda que o fix do
  //     F9 abriu quando o número do rótulo virou portão do upload.
  ok = rodar('Troca de conta: o envio não depende do rótulo', 'node', [
    'scripts/probe-conta-trocada.cjs', buildApp,
  ], { ambiente: { APP_OUT: buildApp } }) && ok;

  // 3g. A janela em que o formulário reaparece no meio do upload (regressão
  //     C4): o efeito de contagem não pode resetar modo/progresso.
  for (const atraso of ['300', '1200']) {
    ok = rodar(`Janela do formulário no upload (POST ${atraso} ms)`, 'node', [
      'scripts/probe-c4-janela-formulario.cjs', buildApp, atraso,
    ]) && ok;
  }

  // 3h. O título do cabeçalho não transborda em nenhuma largura × fonte.
  ok = rodar('Cabeçalho: título cabe em 320/360/393/412 dp', 'node', [
    'scripts/probe-cabecalho-reflow.cjs', buildApp,
  ]) && ok;
}

// 3i. Campo de resposta em questão INTEIRA (card B2-A). Precisa do próprio build
//     porque a sonda troca `desafios/gerador` no require cache: a tela tem de
//     estar num diretório em que ela e o gerador sejam irmãos previsíveis —
//     dentro do build do App eles ficam sob `src/` e a troca não pega.
const buildDesafio = path.join(saida, 'desafio');
process.stdout.write('\n=== Compilando a tela de desafio para a sonda B2-A ===\n');
let buildDesafioOk = false;
try {
  execFileSync('npx', [
    'tsc', 'src/telas/TelaDesafioAlarme.tsx', '--ignoreConfig', '--outDir', buildDesafio,
    '--module', 'commonjs', '--target', 'es2022', '--jsx', 'react-jsx',
    '--skipLibCheck', '--esModuleInterop', '--allowSyntheticDefaultImports',
  ], { cwd: raiz, stdio: ['ignore', 'pipe', 'pipe'] });
  buildDesafioOk = true;
} catch (e) {
  console.error('não foi possível compilar TelaDesafioAlarme.tsx para a sonda B2-A');
  if (e.stderr) console.error(String(e.stderr).slice(0, 500));
  ok = false;
}

if (buildDesafioOk) {
  ok = rodar('Campo de resposta: questão inteira recusa decimal e explica', 'node', [
    'scripts/probe-b2a-resposta-inteira.cjs', buildDesafio,
  ]) && ok;
}

// 4. Contraste do tema (WCAG 1.4.3 / 1.4.11), nos dois temas.
ok = rodar('Contraste do tema', 'node', ['scripts/verifica-contraste.mjs']) && ok;

// 4a. DESPERTADOR NATIVO (card B1-C/D): o módulo local do Expo é quem entrega
//     tela cheia, loop com o app morto e o som de alarme DO APARELHO. A sonda lê
//     o Kotlin/Swift — esta máquina não compila o app (7 GB, OOM-kill duplo) — e
//     cobra a chamada certa, com o argumento certo, no lugar certo.
ok = rodar('Despertador nativo: módulo local (Android)', 'node', [
  'scripts/verifica-despertador-nativo.cjs',
]) && ok;

// 4a-bis. A COSTURA entre o wrapper JS e o módulo nativo, medida por
//     COMPORTAMENTO. Esta etapa existe porque o passo 4a ficou verde com o iOS
//     quebrado: ele olhava o Swift e o wrapper, mas nenhuma asserção ligava as
//     duas pontas. O defeito real era o wrapper descartar o módulo no iOS por
//     exigir `agendar` — nome que só o alvo Android tem.
ok = rodar('Costura do despertador: o wrapper enxerga o módulo do iOS', 'node', [
  'scripts/probe-costura-ios.cjs', saida,
]) && ok;

// 4a-ter. O módulo Kotlin COMPILA. Sem isto, "o módulo está pronto" seria
//     afirmação sem prova: erro de tipo, `@Field` ausente e API que não existe
//     no SDK só apareceriam no build de quem tem RAM. O script roda o
//     compilador do Kotlin isolado, contra `android.jar` e stubs fiéis do
//     `expo-modules-core` (o core real exige Gradle/React).
//     Pula com motivo escrito quando não há `android.jar`/`kotlinc` — pular em
//     silêncio viraria "verde por omissão".
ok = rodar('Módulo nativo: compila em Kotlin (gate do prio-1 do Expo)', 'bash', [
  'scripts/compila-modulo-nativo.sh', path.join(saida, 'modulo-nativo'),
]) && ok;

// 4a-ter. CONTROLE NEGATIVO do gate acima. Um verificador que nunca fica
//     vermelho não é verificador: muta o módulo numa cópia e exige que o gate
//     acuse cada requisito (tela cheia, som de alarme no canal, loop).
ok = rodar('Módulo nativo: o gate morde (controle negativo)', 'node', [
  'scripts/controle-negativo-modulo.cjs',
]) && ok;

// 4b. O som ESCOLHIDO tem de existir como arquivo no aparelho. `SoundResolver`
//     cai para o som padrão do sistema SEM erro quando o nome não está em
//     res/raw, então um app.json sem o array `sounds` deixa o "som do alarme"
//     correto no código e mudo no aparelho. Prova por prebuild real.
//
//     OPT-IN, e a razão é a máquina: `expo prebuild` é compilação nativa
//     (≥1 GB de RSS) e já causou OOM-kill duplo na máquina de 7 GB — derrubou o
//     Hermes e o daemon Java. Duas baterias em vez de uma:
//
//       npm run verificar            → tudo que NÃO materializa `android/`
//       npm run verificar:prebuild   → este passo, e só ele
//
//     Quem chama direto (`node scripts/verificar.cjs`) sem a variável recebe o
//     pulo EXPLÍCITO na saída e na contagem de pulados — nunca um verde mudo.
const prebuildLigado =
  process.env.VERIFICAR_PREBUILD === '1' || process.argv.includes('--prebuild');
process.stdout.write('\n=== Som do alarme publicado em res/raw ===\n');
if (prebuildLigado) {
  // `--prebuild` vai no FILHO também. Sem ele o script isolado se auto-pula e
  // sai com 2 — o portão ficaria VERMELHO por um motivo que parece falha de
  // prebuild quando na verdade é falta de repasse da autorização. Autorização
  // não atravessa processo sozinha: quem liga a etapa tem de passá-la adiante.
  ok = rodar('Som do alarme publicado em res/raw', 'node', [
    'scripts/verifica-som-em-raw.cjs',
    '--prebuild',
  ]) && ok;
} else {
  console.log(
    'PULADO (prebuild desligado — rode `npm run verificar:prebuild` num PC com memória)',
  );
  pulados.push('Som do alarme publicado em res/raw (npm run verificar:prebuild)');
}

// 5. Permissões Android: confere o que o app.json realmente injeta.
//    `expo config --type introspect` não faz o merge de manifesto das
//    bibliotecas (isso é do Gradle), então só validamos o que é nosso.
const introspect = path.join(saida, 'expo-introspect.json');
process.stdout.write('\n=== Config Expo (introspect) ===\n');
let gerou = false;
try {
  // stdio do stderr em 'ignore': o comando emite avisos que não são falha, e o
  // JSON (stdout) vai direto para o arquivo em vez de poluir o relatório.
  const json = execFileSync('npx', ['expo', 'config', '--type', 'introspect', '--json'], {
    cwd: raiz,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  fs.writeFileSync(introspect, json);
  gerou = true;
  console.log(`config gerado (${json.length} bytes) em ${path.basename(introspect)}`);
} catch {
  console.error('não foi possível gerar o introspect do Expo');
}

if (gerou) {
  ok = rodar('Permissões Android no manifesto', 'node', [
    'scripts/verifica-manifest.cjs', introspect,
  ]) && ok;

  // 5b. Controle negativo do verificador acima: sem esta etapa, uma lista de
  //     `exigidas` que perdeu permissão continua verde para sempre. Remove a
  //     permissão do introspect real e exige que o script morda.
  ok = rodar('Controle negativo do verificador de manifesto', 'node', [
    'scripts/controle-negativo-manifesto.cjs', introspect,
    'scripts/verifica-manifest.cjs',
  ]) && ok;
} else {
  ok = false;
}

const totalPulados = pulados.length;
if (totalPulados > 0) {
  console.log(`\n>>> ${totalPulados} etapa(s) PULADA(S) — não contam como verde:`);
  for (const p of pulados) console.log(`    - ${p}`);
}
if (ok && totalPulados > 0) {
  // Nunca dizer "TUDO VERDE" com etapa pulada: seria o portão falso que a
  // própria QA apontou. O status diz o que foi provado e o que não foi.
  console.log(
    `\n>>> VERDE PARCIAL — ${totalPulados} pulado(s), 0 falha(s). ` +
      'A etapa pulada não foi provada nesta máquina: rode com VERIFICAR_PREBUILD=1 num PC com memória.',
  );
} else {
  console.log(`\n${ok ? '>>> TUDO VERDE' : '>>> HÁ FALHAS ACIMA'}`);
}
process.exit(ok ? 0 : 1);
