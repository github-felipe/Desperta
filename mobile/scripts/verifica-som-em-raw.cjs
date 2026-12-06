// Prova que o plugin `expo-notifications` publica os sons em `android/app/src/main/res/raw`.
//
// Por que isto merece uma prova própria: `SoundResolver.resolve()` (nativo) cai
// para o som padrão do sistema **sem erro** quando o nome não está em `res/raw`.
// Ou seja, um `app.json` sem o array `sounds` deixa o R-a "correto no código" e
// mudo no aparelho — o mesmo defeito que o card inteiro existe para matar,
// agora uma camada abaixo do TypeScript.
//
// Roda o config plugin em um diretório temporário e confere o resultado em
// disco. As checagens 1–3 são leitura pura; a 4 roda `expo prebuild` de verdade.
//
// ⚠️ `expo prebuild` é compilação nativa: ≥1 GB de RSS, OOM-kill duplo numa
// máquina de 7 GB. Por isso a checagem 4 é OPT-IN e este script se recusa a
// rodá-la sem confirmação explícita:
//
//   npm run verificar:prebuild          # PC com memória → roda só este passo
//   VERIFICAR_PREBUILD=1 node scripts/verificar.cjs   # suíte inteira + 4b
//
// Sem a confirmação o script imprime `PULADO …` e sai com **2** (não 0): um
// pulo nunca pode ser confundido com um verde. Duas formas de ligar porque
// `--prebuild` funciona em qualquer shell (o npm script não depende de
// `VAR=1 cmd`, que o cmd.exe não entende) e a env var liga a suíte inteira.
//
// Uso: node scripts/verifica-som-em-raw.cjs --prebuild
const fs = require('fs');
const os = require('os');
const path = require('path');

const prebuildLigado =
  process.env.VERIFICAR_PREBUILD === '1' || process.argv.includes('--prebuild');

const raiz = path.resolve(__dirname, '..');
const app = JSON.parse(fs.readFileSync(path.join(raiz, 'app.json'), 'utf8'));

let falhas = 0;
function checar(nome, ok, detalhe) {
  console.log(`${ok ? 'OK   ' : 'FALHA'} ${nome}${detalhe ? ' — ' + detalhe : ''}`);
  if (!ok) falhas++;
}

// --- 1. O app.json declara os sons no plugin certo? -----------------------
const plugins = app.expo.plugins || [];
const entradaNotif = plugins.find((p) =>
  Array.isArray(p) ? p[0] === 'expo-notifications' : p === 'expo-notifications',
);
checar('app.json tem o plugin expo-notifications', Boolean(entradaNotif));
const opcoes = Array.isArray(entradaNotif) ? entradaNotif[1] || {} : {};
const sonsDeclarados = Array.isArray(opcoes.sounds) ? opcoes.sounds : [];
checar(
  'o plugin declara o array `sounds` (sem ele, sound custom cai no padrão SEM erro)',
  sonsDeclarados.length > 0,
  JSON.stringify(sonsDeclarados),
);

// --- 2. Cada som do catálogo está declarado -------------------------------
// Lê os nomes do próprio código (fonte da verdade), não de uma lista paralela.
const sonsTs = fs.readFileSync(path.join(raiz, 'src/servicos/sons.ts'), 'utf8');
const blocoArquivo = sonsTs.match(/ARQUIVO_DOS_SONS[^{]*{([\s\S]*?)}/);
const nomesNoCodigo = blocoArquivo
  ? [...blocoArquivo[1].matchAll(/'([a-z_]+)\.wav'/g)].map((m) => m[1] + '.wav')
  : [];
checar(
  'ARQUIVO_DOS_SONS declara nomes de arquivo',
  nomesNoCodigo.length > 0,
  nomesNoCodigo.join(', '),
);
const declaradosBase = sonsDeclarados.map((s) => path.basename(s));
for (const nome of nomesNoCodigo) {
  checar(
    `'${nome}' (usado pelo código) está no array \`sounds\` do app.json`,
    declaradosBase.includes(nome),
    `sounds=${declaradosBase.join(',')}`,
  );
}

// --- 3. Os arquivos existem de verdade ------------------------------------
for (const rel of sonsDeclarados) {
  const abs = path.resolve(raiz, rel);
  let bytes = 0;
  try { bytes = fs.statSync(abs).size; } catch { bytes = 0; }
  checar(`o arquivo ${rel} existe no repositório`, bytes > 0, `${bytes} bytes`);
}

// --- 4. O plugin COPIA para res/raw (a prova que importa) -----------------
// Roda o config plugin de verdade num projeto temporário e confere o arquivo em
// disco. Grep de código-fonte não serve: `SoundResolver.resolve()` cai para o
// som padrão SEM erro quando o nome não está em res/raw, então a única afirmação
// que vale é "o arquivo está lá".
//
// OPT-IN pelo mesmo motivo do portão: `expo prebuild` derruba esta máquina.
let prebuildPulado = false;
if (!prebuildLigado) {
  console.log(
    'PULADO (prebuild desligado — rode `npm run verificar:prebuild` num PC com memória)',
  );
  prebuildPulado = true;
} else {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'desperta-raw-'));
  try {
    fs.mkdirSync(path.join(tmp, 'assets/sons'), { recursive: true });
    for (const rel of sonsDeclarados) {
      fs.copyFileSync(path.resolve(raiz, rel), path.join(tmp, rel));
    }
    fs.writeFileSync(
      path.join(tmp, 'app.json'),
      JSON.stringify({
        expo: {
          name: 't', slug: 't', version: '1.0.0', sdkVersion: '58.0.0',
          plugins: [['expo-notifications', { sounds: sonsDeclarados }]],
        },
      }),
    );
    // Pré-requisitos que o prebuild procura antes de rodar.
    fs.mkdirSync(path.join(tmp, 'android/app/src/main'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'index.js'), '');
    fs.writeFileSync(
      path.join(tmp, 'package.json'),
      JSON.stringify({ name: 't', version: '1.0.0', main: 'index.js', dependencies: { expo: '*' } }),
    );
    // Os config plugins são resolvidos a partir do projeto: sem o node_modules o
    // prebuild falha em `withConfigPlugins` antes de chegar aos sons.
    fs.symlinkSync(path.join(raiz, 'node_modules'), path.join(tmp, 'node_modules'), 'dir');

    const { execFileSync } = require('child_process');
    // Binário LOCAL do projeto: `npx expo` pode resolver o `expo-cli` legado, que
    // não roda em Node 17+ e falha antes de aplicar qualquer mod.
    const binLocal = path.join(raiz, 'node_modules', 'expo', 'bin', 'cli');
    let prebuildOk = true;
    try {
      execFileSync(
        process.execPath,
        [binLocal, 'prebuild', '--platform', 'android', '--no-install', '--skip-dependency-update', 'expo'],
        { cwd: tmp, stdio: ['ignore', 'pipe', 'pipe'], env: process.env, timeout: 240000 },
      );
    } catch (e) {
      prebuildOk = false;
      const err = String((e.stdout || '') + (e.stderr || '')).split('\n').filter(Boolean).slice(-3).join(' | ');
      checar('prebuild de android completou', false, err.slice(0, 240));
    }

    if (prebuildOk) {
      const raw = path.join(tmp, 'android/app/src/main/res/raw');
      for (const rel of sonsDeclarados) {
        const destino = path.join(raw, path.basename(rel));
        let bytes = 0;
        try { bytes = fs.statSync(destino).size; } catch { bytes = 0; }
        checar(
          `prebuild publicou ${path.basename(rel)} em android/app/src/main/res/raw`,
          bytes > 0,
          `${bytes} bytes`,
        );
      }
    }
  } finally {
    try {
      fs.rmSync(tmp, { recursive: true, force: true });
    } catch { /* nada a fazer */ }
  }
}

console.log(`\n>>> ${falhas} falha(s)`);
// Falha vence pulo. Sem esta ordem, um defeito nas checagens 1–3 (que rodam
// sempre) sairia com exit 2 e o chamador leria "etapa pulada" em vez de
// "verificação vermelha" — o mesmo verde-por-omissão, agora invertido.
if (falhas > 0) {
  process.exit(1);
}
if (prebuildPulado) {
  console.log('>>> 1 etapa PULADA (prebuild) — não é verde: rode com VERIFICAR_PREBUILD=1 num PC com memória');
  // Exit 2 (não 0): o pulo precisa ser distinguível de sucesso por quem chama.
  process.exit(2);
}
process.exit(0);
