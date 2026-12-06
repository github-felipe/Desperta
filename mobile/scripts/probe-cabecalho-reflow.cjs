// SONDA — o cabeçalho cabe LADO A LADO na fonte atual? (resíduo F2)
//
// `mede_f2.py` prova que existe um teto (`maxFontSizeMultiplier`), mas essa prop
// só clampa ACIMA do próprio valor: com teto 1,4 a faixa 1,05×–1,30× segue
// crescendo com o sistema. Responder "tem teto?" não prova "não transborda".
// Esta sonda mede o FATO no render: para cada (largura, fontScale), lê a
// decisão de layout e compara a coluna disponível com a largura do texto.
//
// Modelo (dp), conferido contra `mede_f2_titulo.py` do aceite:
//   uteis        = largura - 40                  (paddingHorizontal 20)
//   slot         = k*76,2 + 20                   ("Sincronizar" 14 pt + padding 10)
//   coluna título= uteis - 12 - slot - 4 - 48    (gaps + pílula "+")
//   título       = k*110,5                       ("Alarmes" 28 pt/600, letterSpacing -0,5)
//   lado a lado cabe sse  k*186,7 <= largura - 124
//
// Critério: em TODA combinação, ou o cabeçalho empilhou e o título cabe nos
// úteis, ou está lado a lado e a coluna comporta o título. "Lado a lado e não
// cabe" é falha — é exatamente o defeito do aceite.
//
// Uso: node scripts/probe-cabecalho-reflow.cjs <dir-do-build>
const path = require('path');

const alvo = process.argv[2];
if (!alvo) {
  console.error('uso: node scripts/probe-cabecalho-reflow.cjs <dir-do-build>');
  process.exit(2);
}
const OUT = alvo;

// ---------- métrica de fonte (dp em 1,00×) ----------
const W_TITULO = 110.5;
const W_SLOT = 76.2;
const PADDING_TELA = 40; // 20 × 2
const GAPS_E_PILULA = 64; // gap 12 + gap 4 + pílula 48
const PADDING_SLOT = 20;

// ---------- plataforma mínima ----------
let dims = { width: 360, height: 800, scale: 2, fontScale: 1 };
const RN = {
  Platform: { OS: 'ios', select: (o) => o.ios ?? o.default },
  StyleSheet: {
    create: (o) => o,
    flatten: (s) => (Array.isArray(s) ? Object.assign({}, ...s.map(RN.StyleSheet.flatten)) : s || {}),
    absoluteFillObject: {},
    hairlineWidth: 1,
  },
  useColorScheme: () => 'dark',
  useWindowDimensions: () => dims,
  AccessibilityInfo: {
    announceForAccessibility: () => {},
    setAccessibilityFocus: () => {},
    isReduceMotionEnabled: async () => false,
    addEventListener: () => ({ remove: () => {} }),
  },
  PixelRatio: { get: () => 2, getFontScale: () => 1, roundToNearestPixel: (v) => v },
  Alert: { alert: () => {} },
  findNodeHandle: () => null,
  View: 'View', Text: 'Text', Pressable: 'Pressable', ScrollView: 'ScrollView',
  Modal: 'Modal', ActivityIndicator: 'ActivityIndicator', Switch: 'Switch',
  TextInput: 'TextInput', KeyboardAvoidingView: 'KeyboardAvoidingView',
};

const Module = require('module');
const original = Module._resolveFilename;
// `node_modules` do PROJETO: o build das sondas não carrega um, e o App e a
// sonda têm de resolver `react` pelo mesmo caminho (senão "Invalid hook call").
const NM = path.join(__dirname, '..', 'node_modules');
if (!(process.env.NODE_PATH || '').split(path.delimiter).includes(NM)) {
  process.env.NODE_PATH = [NM, process.env.NODE_PATH].filter(Boolean).join(path.delimiter);
  Module._initPaths();
}
Module._resolveFilename = function (pedido, ...resto) {
  if (pedido === 'react-native') return '@m:rn';
  if (pedido === '@expo/vector-icons') return '@m:icons';
  if (pedido === 'react-native-safe-area-context') return '@m:sac';
  if (/\.(wav|mp3|m4a|ogg|png|jpg|ttf)$/.test(pedido)) return '@m:asset';
  return original.call(this, pedido, ...resto);
};
const registrar = (id, exports) => {
  require.cache[id] = { id, filename: id, loaded: true, exports: { ...exports, __esModule: true } };
};
registrar('@m:rn', { ...RN, default: RN });
registrar('@m:sac', {
  SafeAreaProvider: 'SafeAreaProvider',
  SafeAreaView: 'SafeAreaView',
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
});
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

let falhas = 0;
const checar = (nome, ok, detalhe) => {
  console.log(`${ok ? 'OK   ' : 'FALHA'} ${nome}${detalhe ? ' — ' + detalhe : ''}`);
  if (!ok) falhas++;
};

(async () => {
  let TR;
  try {
    TR = require('react-test-renderer');
  } catch {
    console.log('PULADO: react-test-renderer não está instalado');
    process.exit(0);
  }
  const React = require('react');
  const { CabecalhoApp } = require(path.join(OUT, 'src/componentes/CabecalhoApp.js'));

  const render = (width, fontScale) => {
    dims = { width, height: 800, scale: 2, fontScale };
    let t;
    TR.act(() => {
      t = TR.create(
        React.createElement(CabecalhoApp, {
          conta: { modo: 'convidado' },
          proximo: null,
          aoAdicionar: () => {},
          aoSincronizar: () => {},
          aoSair: () => {},
        }),
      );
    });
    return t;
  };

  // Lê a decisão do render: o título (accessibilityRole="header") e o estilo da
  // coluna esquerda (o ancestral View que tem `flex`/`flexBasis`).
  const decisao = (t) => {
    const titulo = t.root.findAll((n) => n.type === 'Text'
      && n.props.accessibilityRole === 'header')[0];
    if (!titulo) return null;
    let coluna = titulo.parent;
    let estilo = null;
    while (coluna) {
      const e = RN.StyleSheet.flatten(coluna.props.style) || {};
      if ('flex' in e || 'flexBasis' in e) { estilo = e; break; }
      coluna = coluna.parent;
    }
    return {
      empilhado: Boolean(estilo && estilo.flexBasis === '100%'),
      teto: titulo.props.maxFontSizeMultiplier,
      texto: String(titulo.props.children),
    };
  };

  console.log('largura  fontScale   layout        coluna    título    par   veredito');
  const casos = [];
  for (const width of [320, 360, 393, 412]) {
    for (const k of [1.0, 1.05, 1.1, 1.2, 1.3, 1.4, 1.5, 2.0]) {
      const d = decisao(render(width, k));
      if (!d) {
        checar(`cabeçalho renderiza em ${width} dp / ${k}×`, false, 'título não encontrado');
        continue;
      }
      const uteis = width - PADDING_TELA;
      const kEfetivo = typeof d.teto === 'number' ? Math.min(k, d.teto) : k;
      const titulo = kEfetivo * W_TITULO;
      const coluna = d.empilhado
        ? uteis
        : uteis - GAPS_E_PILULA - (kEfetivo * W_SLOT + PADDING_SLOT);
      const cabe = titulo <= coluna + 0.05;
      casos.push({ width, k, empilhado: d.empilhado, cabe, titulo, coluna, teto: d.teto });

      console.log(
        `${String(width).padStart(7)} ${String(k).padStart(10)}   `
        + `${(d.empilhado ? 'empilhado' : 'lado a lado').padEnd(12)} `
        + `${coluna.toFixed(1).padStart(7)} ${titulo.toFixed(1).padStart(9)} `
        + `${(kEfetivo * (W_TITULO + W_SLOT)).toFixed(1).padStart(7)}   `
        + `${cabe ? 'cabe' : 'TRANSBORDA'}`,
      );
      checar(`F2 ${width} dp / ${k}× o título cabe`,
        cabe, `título=${titulo.toFixed(1)} dp coluna=${coluna.toFixed(1)} dp`);
    }
  }

  const semTeto = casos.filter((c) => c.teto === undefined || c.teto === null);
  checar('F2 o título carrega `maxFontSizeMultiplier` em todos os casos',
    semTeto.length === 0,
    semTeto.length ? `${semTeto.length} sem teto` : `${casos.length}/${casos.length} com teto`);

  const transbordou = casos.filter((c) => !c.cabe);
  checar('F2 nenhuma combinação largura × fonte transborda',
    transbordou.length === 0,
    transbordou.length
      ? transbordou.map((c) => `${c.width}dp/${c.k}×`).join(', ')
      : `${casos.length} combinações`);

  // O caso do aceite tem de seguir lado a lado em 320 dp / 1,00× — empilhar
  // sempre "resolveria" o transbordo destruindo o desenho.
  const normal = casos.find((c) => c.width === 320 && c.k === 1.0);
  checar('F2 (controle) em 320 dp / 1,00× o cabeçalho continua LADO A LADO',
    Boolean(normal) && !normal.empilhado,
    normal ? (normal.empilhado ? 'empilhou' : 'lado a lado') : 'caso ausente');

  // E acima do limiar derivado tem de empilhar, não cortar.
  const apertado = casos.find((c) => c.width === 320 && c.k === 1.1);
  checar('F2 (controle) em 320 dp / 1,10× o cabeçalho empilha',
    Boolean(apertado) && apertado.empilhado,
    apertado ? (apertado.empilhado ? 'empilhado' : 'lado a lado') : 'caso ausente');

  console.log(`\n>>> ${falhas} falha(s)`);
  process.exit(falhas === 0 ? 0 : 1);
})().catch((e) => {
  console.error('ERRO na sonda:', (e && e.stack) || e);
  process.exit(3);
});
