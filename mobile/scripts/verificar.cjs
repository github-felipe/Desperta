// Verifica o app mobile de ponta a ponta, sem device:
//   1. compila o TypeScript do app (o mesmo código que roda no aparelho)
//   2. roda o gerador de desafios contra um parser independente
//   3. roda a lógica de agenda/soneca contra mocks de expo-notifications
//   4. confere o tema (contraste WCAG) — verifica-contraste.mjs
//   5. confere que as permissões Android chegam ao manifesto gerado
//
// Uso: node scripts/verificar.cjs
// Sai com 1 se qualquer etapa falhar.
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const raiz = path.resolve(__dirname, '..');
const saida = fs.mkdtempSync(path.join(os.tmpdir(), 'desperta-verifica-'));

function rodar(titulo, comando, args, opcoes = {}) {
  process.stdout.write(`\n=== ${titulo} ===\n`);
  try {
    const saida = execFileSync(comando, args, {
      cwd: opcoes.cwd ?? raiz,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    if (saida.trim()) console.log(saida.trim());
    return true;
  } catch (e) {
    if (e.stdout) console.log(e.stdout.trim());
    if (e.stderr) console.error(e.stderr.trim());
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
process.stdout.write('\n=== Primeiro frame do convidado (sem spinner) ===\n');
try {
  execFileSync('npx', [
    'tsc', 'App.tsx', '--ignoreConfig', '--outDir', buildApp,
    '--module', 'commonjs', '--target', 'es2022', '--jsx', 'react-jsx',
    '--skipLibCheck', '--esModuleInterop', '--allowSyntheticDefaultImports',
  ], { cwd: raiz, stdio: ['ignore', 'pipe', 'pipe'] });
  ok = rodar('Primeiro frame do convidado', 'node', [
    'scripts/probe-frame1.cjs', buildApp,
  ]) && ok;
} catch (e) {
  console.error('não foi possível compilar App.tsx para a sonda de frame 1');
  if (e.stderr) console.error(String(e.stderr).slice(0, 500));
  ok = false;
}

// 4. Contraste do tema (WCAG 1.4.3 / 1.4.11), nos dois temas.
ok = rodar('Contraste do tema', 'node', ['scripts/verifica-contraste.mjs']) && ok;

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
} else {
  ok = false;
}

console.log(`\n${ok ? '>>> TUDO VERDE' : '>>> HÁ FALHAS ACIMA'}`);
process.exit(ok ? 0 : 1);
