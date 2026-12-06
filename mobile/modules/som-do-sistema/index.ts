/**
 * Módulo local do despertador (`SomDoSistema`).
 *
 * Existe porque `expo-notifications` não cobre três requisitos de despertador:
 * som de alarme do aparelho no canal, tela cheia no disparo e som em loop com o
 * app morto. É módulo LOCAL do `expo-modules-core` — o mecanismo oficial de
 * extensão do Expo — e nasce com dois alvos: `android/` (Kotlin) e `ios/`
 * (Swift + AlarmKit no iOS 26+).
 *
 * O default é `null` num build sem o módulo (Expo Go, web). Quem consome deve
 * usar `src/servicos/despertadorNativo.ts`, que trata esse caso, e não este
 * import direto.
 */
export { default } from './src/SomDoSistemaModule';
export * from './src/SomDoSistema.types';
