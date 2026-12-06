// CONTROLE NEGATIVO do gate do módulo nativo (`compila-modulo-nativo.sh`).
//
// Por que existe: um verificador que nunca fica vermelho não é verificador. O
// cofre já registrou esse modo de falha em
// `verificacao/controle-negativo-separa-passa-de-prova` — "criterio cravado como
// literal não é sonda". Aqui a mutação é aplicada numa CÓPIA do módulo (o repo
// fica intocado) e o gate é rodado contra a cópia.
//
// Três mutações, cada uma ligada a um requisito do card:
//
//   1. remove `setFullScreenIntent`          → R-c (tela cheia) tem de morder
//   2. remove `setSound` do canal            → R-b/R-e (som de alarme) tem de morder
//   3. remove `isLooping = true`             → loop com o app morto tem de morder
//
// Uso: node scripts/controle-negativo-modulo.cjs
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const raiz = path.resolve(__dirname, '..');
const gate = path.join(raiz, 'scripts', 'compila-modulo-nativo.sh');
const moduloPacote = path.join(
  raiz, 'modules', 'som-do-sistema', 'android', 'src', 'main', 'java', 'expo', 'modules', 'somdosistema'
);

let falhas = 0;
let pulados = 0;
function checar(nome, ok, detalhe) {
  console.log(`${ok ? 'OK   ' : 'FALHA'} ${nome}${detalhe ? ' — ' + detalhe : ''}`);
  if (!ok) falhas++;
}

if (process.platform !== 'linux' && process.platform !== 'darwin') {
  console.log('PULADO: o gate do módulo depende de bash + kotlinc do gradle cache.');
  process.exit(0);
}
if (!fs.existsSync(gate)) {
  console.log(`PULADO: ${path.relative(raiz, gate)} não existe nesta árvore.`);
  process.exit(0);
}

/**
 * Copia o módulo para um diretório temporário com a árvore que o gate espera
 * (`mobile/modules/som-do-sistema/android/src/main/java/expo/modules/somdosistema/`),
 * para poder rodar o MESMO script apontando para lá.
 *
 * A cópia preserva o pacote (`expo/modules/somdosistema`): o Kotlin exige que o
 * diretório case com o `package`, e o gate varre `.../src/main/java` inteiro.
 */
function copiarModulo(destino) {
  const base = path.join(destino, 'modules', 'som-do-sistema', 'android', 'src', 'main', 'java');
  const alvo = path.join(base, 'expo', 'modules', 'somdosistema');
  fs.mkdirSync(alvo, { recursive: true });
  for (const arquivo of fs.readdirSync(moduloPacote)) {
    if (arquivo.endsWith('.kt')) {
      fs.copyFileSync(path.join(moduloPacote, arquivo), path.join(alvo, arquivo));
    }
  }
  // O gate resolve `scripts/stubs` relativo à raiz dele; espelhamos o layout.
  const stubsOrigem = path.join(raiz, 'scripts', 'stubs');
  const stubsDestino = path.join(destino, 'scripts', 'stubs');
  fs.mkdirSync(stubsDestino, { recursive: true });
  (function copiarArvore(de, para) {
    for (const entrada of fs.readdirSync(de, { withFileTypes: true })) {
      const origem = path.join(de, entrada.name);
      const saida = path.join(para, entrada.name);
      if (entrada.isDirectory()) {
        fs.mkdirSync(saida, { recursive: true });
        copiarArvore(origem, saida);
      } else {
        fs.copyFileSync(origem, saida);
      }
    }
  })(stubsOrigem, stubsDestino);
  return alvo;
}

/** Roda o gate com a raiz apontando para uma cópia. */
function rodarGate(raizFalsa) {
  // O gate calcula a raiz a partir da própria localização; copiamos o script
  // para a raiz falsa em `scripts/` para que ele resolva lá.
  const destinoScript = path.join(raizFalsa, 'scripts', 'compila-modulo-nativo.sh');
  fs.mkdirSync(path.dirname(destinoScript), { recursive: true });
  fs.copyFileSync(gate, destinoScript);
  const r = spawnSync('bash', [destinoScript, path.join(raizFalsa, 'out')], {
    encoding: 'utf8',
    timeout: 900000,
  });
  return { status: r.status, saida: (r.stdout || '') + (r.stderr || '') };
}

// Quantas mutações a bateria tem. Usado para marcar "tudo pulado" quando o gate
// não roda, sem quebrar quando alguém adicionar uma mutação nova.
const mutacoes_total = 3;

const tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'desperta-controle-modulo-'));
try {
  // --- 0. Sanidade: a árvore intacta passa -------------------------------
  console.log('# Sanidade — a árvore SEM mutação tem de passar');
  const limpo = path.join(tmpBase, 'limpo');
  copiarModulo(limpo);
  const semMutacao = rodarGate(limpo);
  const gateIndisponivel = semMutacao.status === 3 || /^PULADO:/m.test(semMutacao.saida);
  if (gateIndisponivel) {
    // Sem android.jar/kotlinc não há sanidade nem mutação: toda a bateria é
    // PULADA. Sair 0 seria verde por omissão; sair 1 acusaria defeito
    // inexistente. O 3 diz exatamente o que aconteceu.
    console.log('PULADO árvore intacta: o gate não pôde rodar (sem android.jar/kotlinc) — nada foi provado');
    pulados = mutacoes_total;
  } else {
    checar('árvore intacta: gate termina em 0', semMutacao.status === 0,
      `exit=${semMutacao.status}`);
    checar('árvore intacta: 0 símbolo ausente',
      />>> 0 falha\(s\)/.test(semMutacao.saida),
      (semMutacao.saida.split('\n').filter((l) => l.includes('FALHA')).join(' | ') || 'sem linha FALHA').slice(0, 200));
  }

  // --- Mutações --------------------------------------------------------
  const mutacoes = [
    {
      nome: 'R-c remove setFullScreenIntent',
      arquivo: 'NotificacaoDeAlarme.kt',
      de: /builder\.setFullScreenIntent\(abre,\s*true\)/,
      para: '// setFullScreenIntent removido pelo controle negativo',
      linhaAcusada: /FALHA R-c setFullScreenIntent/,
    },
    {
      nome: 'R-b/R-e remove setSound do canal',
      arquivo: 'Canais.kt',
      de: 'setSound(uriDoSom, atributosDeAlarme())',
      para: '// setSound removido pelo controle negativo',
      linhaAcusada: /FALHA R-b o canal não liga som \+ atributos/,
    },
    {
      nome: 'loop remove isLooping (o som toca uma vez)',
      arquivo: 'SomDoAlarmeService.kt',
      de: 'isLooping = true',
      para: 'isLooping = false',
      linhaAcusada: /FALHA loop do som com o app morto/,
    },
  ];

  for (const [indice, mut] of mutacoes.entries()) {
    console.log(`\n# Mutação ${indice + 1} — ${mut.nome}`);
    const dir = path.join(tmpBase, `mut${indice}`);
    const alvo = copiarModulo(dir);
    const arquivo = path.join(alvo, mut.arquivo);
    const antes = fs.readFileSync(arquivo, 'utf8');
    const depois = antes.replace(mut.de, mut.para);
    checar(`${mut.arquivo}: a mutação se aplicou (senão não testa nada)`,
      depois !== antes, 'substituição sem efeito');
    if (depois === antes) continue;
    fs.writeFileSync(arquivo, depois);

    const r = rodarGate(dir);
    // exit 3 = não foi possível provar (falta android.jar/kotlinc). NÃO é
    // "o gate mordeu": antes, `status !== 0` aceitava o 3 e o controle negativo
    // aprovava um gate que nunca rodou — o verde por omissão que este arquivo
    // existe para impedir. Agora o 3 vira PULADO e não conta como prova.
    if (r.status === 3 || /^PULADO:/m.test(r.saida)) {
      console.log(`PULADO ${mut.nome}: o gate não pôde rodar (sem android.jar/kotlinc) — não prova nada`);
      pulados += 1;
      continue;
    }
    checar(`${mut.nome}: gate SAI com 1 (reprovou)`, r.status === 1, `exit=${r.status}`);
    checar(`${mut.nome}: a linha acusada é a do requisito`,
      mut.linhaAcusada.test(r.saida),
      (r.saida.split('\n').filter((l) => l.includes('FALHA')).join(' | ') || 'nenhuma linha FALHA').slice(0, 220));
  }
} finally {
  try {
    fs.rmSync(tmpBase, { recursive: true, force: true });
  } catch { /* nada a fazer */ }
}

console.log(`\n>>> ${falhas} falha(s)` + (pulados ? ` — ${pulados} mutação(ões) PULADA(S): o gate não rodou nesta máquina` : ''));
if (falhas > 0) process.exit(1);
// Todas as mutações puladas = nenhuma prova. Sair 0 aqui seria verde por omissão.
if (pulados > 0) {
  console.log('>>> SEM PROVA: nenhuma mutação exercitou o gate (falta android.jar/kotlinc no cache do Gradle).');
  process.exit(3);
}
process.exit(0);
