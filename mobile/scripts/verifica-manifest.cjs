// Confere que as permissões declaradas em app.json chegam ao AndroidManifest
// gerado pelo prebuild (introspect). Sem isso, `delivery: 'alarmClock'` cai
// silenciosamente para 'bestEffort' no Android 12+ e o despertador atrasa.
const fs = require('fs');
const caminho = process.argv[2];
if (!caminho) {
  console.error('uso: node verifica-manifest.cjs <expo-introspect.json>');
  process.exit(2);
}
const bruto = fs.readFileSync(caminho, 'utf8');
const cfg = JSON.parse(bruto);

// O introspect aninha o manifesto gerado; procuramos as uses-permission em
// qualquer ponto em vez de fixar um caminho que muda entre versões do Expo.
const nomes = new Set();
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
      if (nome) nomes.add(nome);
    }
  }
  Object.values(no).forEach(varrer);
})(cfg);

// Só as permissões que PRECISAM vir do app.json: o `expo config --type
// introspect` aplica os config plugins no nível de config, não o merge de
// manifestos das bibliotecas (feito pelo Gradle no build). POST_NOTIFICATIONS,
// por exemplo, vem do AndroidManifest.xml do próprio expo-notifications e por
// isso não aparece aqui — assertá-la neste script daria falso negativo.
const exigidas = [
  'android.permission.SCHEDULE_EXACT_ALARM',
  'android.permission.RECEIVE_BOOT_COMPLETED',
  'android.permission.VIBRATE',
];

console.log('Permissões encontradas no manifesto gerado:');
[...nomes].sort().forEach((n) => console.log('  - ' + n));

let falhas = 0;
for (const p of exigidas) {
  const ok = nomes.has(p);
  console.log(`${ok ? 'OK   ' : 'FALHA'} ${p}`);
  if (!ok) falhas++;
}
console.log(`\n>>> ${falhas} permissão(ões) ausente(s)`);
process.exit(falhas === 0 ? 0 : 1);
