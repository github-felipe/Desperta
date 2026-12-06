// Confere as permissões do AndroidManifest gerado pelo prebuild (introspect).
//
// Duas direções, porque só uma deixava passar defeito:
//
//   1. POSITIVA — as permissões que o app precisa de fato têm de estar lá. Sem
//      isso, `delivery: 'alarmClock'` cai silenciosamente para 'bestEffort' no
//      Android 12+ e o despertador atrasa.
//   2. NEGATIVA — permissões sensíveis que o app NÃO usa não podem existir.
//      Foi exatamente essa lacuna que deixou `RECORD_AUDIO` passar: o script só
//      conhecia a lista do que precisa existir, então uma permissão sensível
//      entrando pelos defaults de um config plugin de biblioteca ia verde.
const fs = require('fs');
const caminho = process.argv[2];
if (!caminho) {
  console.error('uso: node verifica-manifest.cjs <expo-introspect.json>');
  process.exit(2);
}
const bruto = fs.readFileSync(caminho, 'utf8');
const cfg = JSON.parse(bruto);

// Coleta as uses-permission separando DECLARAÇÃO de REMOÇÃO.
// `android.blockedPermissions` do app.json emite a permissão com
// `tools:node="remove"`: ela aparece no XML, mas o merge do Gradle a apaga no
// build final. Tratar as duas igual daria falso negativo — acusaria justamente
// a permissão que foi removida.
const declaradas = new Set();
const removidas = new Set();
const ambiguas = new Set();
(function varrer(no) {
  if (!no || typeof no !== 'object') return;
  if (Array.isArray(no)) {
    no.forEach(varrer);
    return;
  }
  const perm = no['uses-permission'];
  if (Array.isArray(perm)) {
    for (const p of perm) {
      const nome = p && p['$'] && p['$']['android:name'];
      if (!nome) continue;
      if (p.$['tools:node'] === 'remove') {
        if (declaradas.has(nome)) ambiguas.add(nome);
        removidas.add(nome);
      } else {
        if (removidas.has(nome)) ambiguas.add(nome);
        declaradas.add(nome);
      }
    }
  }
  Object.values(no).forEach(varrer);
})(cfg);

// Só as permissões que PRECISAM aparecer no introspect: o `expo config --type
// introspect` aplica os config plugins no nível de config, não o merge de
// manifestos das bibliotecas (feito pelo Gradle no build). POST_NOTIFICATIONS,
// por exemplo, vem do AndroidManifest.xml do próprio expo-notifications e por
// isso não aparece aqui — assertá-la neste script daria falso negativo.
//
// FOREGROUND_SERVICE* vêm do plugin do expo-audio com `enableBackgroundPlayback`
// (o despertador precisa tocar em segundo plano); MODIFY_AUDIO_SETTINGS é
// incondicional no plugin. Todos aparecem no introspect, então dá para exigir.
const exigidas = [
  'android.permission.USE_EXACT_ALARM',
  'android.permission.SCHEDULE_EXACT_ALARM',
  'android.permission.RECEIVE_BOOT_COMPLETED',
  'android.permission.VIBRATE',
  'android.permission.MODIFY_AUDIO_SETTINGS',
  'android.permission.FOREGROUND_SERVICE',
  'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK',
];

// Permissões sensíveis que o app NÃO usa. O app só TOCA áudio (0 arquivos
// gravam; 2 usam useAudioPlayer), escolhe arquivo por SAF/ACTION_OPEN_DOCUMENT
// (o picker copia para o cache do próprio app, sem storage amplo) e não desenha
// sobre outros apps — o despertador é notificação, não overlay.
//
// Origem de cada uma, para quem for mexer nesta lista:
//   RECORD_AUDIO              — expo-audio: `recordAudioAndroid` é true por
//                               padrão e `microphonePermission: false` só vale
//                               no iOS. A chave do Android é outra.
//   SYSTEM_ALERT_WINDOW       — permissão OPCIONAL do template base do Expo
//                               (@expo/config-plugins, getAndroidManifestTemplate),
//                               gravada em android/app/src/main/ (não em
//                               src/debug/, que é só o overlay do RN). Vai para o
//                               release.
//   READ/WRITE_EXTERNAL_STORAGE — mesmo template base, com maxSdkVersion=32.
//                               O DocumentPicker usa ACTION_OPEN_DOCUMENT +
//                               copyToCacheDirectory, que não precisam disso.
//   FOREGROUND_SERVICE_MICROPHONE — só entra com `enableBackgroundRecording`,
//                               que o app não usa. É o par "de serviço" do
//                               RECORD_AUDIO: aparece na ficha como microfone em
//                               segundo plano.
const proibidas = [
  'android.permission.RECORD_AUDIO',
  'android.permission.FOREGROUND_SERVICE_MICROPHONE',
  'android.permission.SYSTEM_ALERT_WINDOW',
  'android.permission.READ_EXTERNAL_STORAGE',
  'android.permission.WRITE_EXTERNAL_STORAGE',
];

console.log('Permissões declaradas no manifesto gerado:');
[...declaradas].sort().forEach((n) => console.log('  - ' + n));
if (removidas.size) {
  console.log('\nRemovidas via blockedPermissions (tools:node="remove"):');
  [...removidas].sort().forEach((n) => console.log('  - ' + n));
}

let falhas = 0;

console.log('\n--- Exigidas (têm de existir) ---');
for (const p of exigidas) {
  const ok = declaradas.has(p);
  console.log(`${ok ? 'OK   ' : 'FALHA'} ${p}`);
  if (!ok) falhas++;
}

console.log('\n--- Sensíveis (não podem existir) ---');
for (const p of proibidas) {
  const ok = !declaradas.has(p);
  console.log(`${ok ? 'OK   ' : 'FALHA'} ${p}`);
  if (!ok) {
    falhas++;
    console.log('       o app não usa esta permissão; corrija a origem ou, se o');
    console.log('       uso for real, documente aqui e tire-a da lista de proibidas.');
  }
}

// Ambíguo: declarada E removida no mesmo manifesto. Não deveria acontecer, e
// se acontecer é sinal de que alguma coisa re-declarou o que já ia ser apagado.
for (const p of ambiguas) {
  falhas++;
  console.log(`FALHA ${p} declarada E removida no mesmo manifesto (ambíguo)`);
}

console.log(`\n>>> ${falhas} falha(s)`);
process.exit(falhas === 0 ? 0 : 1);
