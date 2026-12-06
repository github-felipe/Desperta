# ADR — despertador nativo: módulo local do Expo, não `@notifee/react-native`

**Status:** aceita
**Card:** B1-C/D (tela cheia no disparo, loop com o app morto, som de alarme do
aparelho)
**Data:** 2026-12-06

## Contexto

O `expo-notifications@58.1.11` cobre 4 dos 7 requisitos de um despertador e falha
nos três que o usuário percebe. Medido no pacote instalado, não de memória:

| requisito | `expo-notifications@58` |
| :--- | :--- |
| `AlarmManager.setAlarmClock()` | **expõe** (`delivery: 'alarmClock'`) |
| canal com `AudioAttributes(USAGE_ALARM)` | **expõe** (`audioAttributes.usage`) |
| som escolhido pelo usuário | **expõe** (`sound` no canal + plugin `sounds`) |
| `setFullScreenIntent()` | **não** — `grep -ri fullscreen` → 0 ocorrências |
| `Notification.CATEGORY_ALARM` | **não** — `categoryIdentifier` só vira ação |
| som em loop com o app morto | **não** — `registerTaskAsync` é FCM-only |
| som de alarme **do aparelho** (`content://settings/system/alarm_alert`) | **não** — `SoundResolver` só resolve nome em `res/raw`, e cai em `DEFAULT_NOTIFICATION_URI` **sem erro** |

Os três "não" são de natureza, não de configuração: os dois primeiros não existem
no builder da lib, o terceiro exige processo vivo. Fechar a lacuna pede código
nativo.

## Decisão

**Módulo local do Expo** em `mobile/modules/som-do-sistema` (Kotlin, via
`expo-modules-core`).

## Por que não `@notifee/react-native@9.1.8`

Cinco motivos medidos no pacote, não impressões:

1. **Parado desde 2024-12-20.** O critério do usuário é "se quebrar, sai correção
   da biblioteca". Dois anos sem release não satisfaz isso.
2. **Conflito de build real.** `android/build.gradle` do pacote fixa
   `compileSdkVersion = 34`, usa `lintOptions` e o plugin
   `io.invertase.gradle.build 1.5`. Este projeto roda **AGP 9.2.1, Gradle 9.4.1,
   compileSdk 37** — e o AGP 9 **removeu** o DSL `lintOptions`. O build quebraria
   no módulo da biblioteca.
3. **Não cobre o requisito inteiro.** `ChannelManager.java:76-81` **força**
   `AudioAttributes.USAGE_NOTIFICATION` ao criar canal. Para ter `USAGE_ALARM`
   seria preciso o canal do **expo** + a notificação do **notifee** — dois stacks
   para o mesmo alarme, cada um com o seu cancelamento.
4. **`foregroundServiceType="shortService"`** no FGS do pacote: teto de ~3 min.
   Alarme que toca até o usuário desligar não cabe.
5. **Versão dinâmica no Gradle:** `implementation(group:'app.notifee',
   name:'core', version:'+')` com AAR vendorizado de versão datada
   (`202108261754`). O artefato que entra no APK pode mudar sem mudar o
   `package-lock.json`.

## Por que módulo local é prioridade 1, não 3

A classificação anterior tratava "módulo nativo" como "API crua do SO"
(prioridade 3 na regra Expo → RN → SO). **Isso está errado.**
`npx create-expo-module --local` + `expo-modules-core` é o mecanismo **oficial**
de extensão do Expo — `ModuleDefinition`, `Function`, `AsyncFunction`,
`requireNativeModule`. Não é escapar do Expo; é usá-lo como ele foi desenhado.
Pela regra do usuário, é **prioridade 1**.

## Consequências

**Boas.**

- Os três requisitos são entregues sem terceiro parado, sem dois stacks e sem
  versão dinâmica no Gradle.
- O módulo compila no **nosso** prebuild e acompanha a versão do SDK.
- O som de alarme do aparelho vem da URI **simbólica**
  (`RingtoneManager.getDefaultUri(TYPE_ALARM)`), resolvida pelo SO na hora de
  tocar. Guardar a "actual" (`getActualDefaultRingtoneUri`) congelaria o toque
  de hoje: o usuário troca o som do despertador no relógio do celular e o app
  continua tocando o antigo, sem ter como consertar. A "actual" é usada **só**
  para responder "este aparelho tem som de alarme?".

**Custos, ditos por inteiro.**

- **Manutenção é nossa.** Uma quebra de API do Android é um commit nosso, não um
  `npm update`. É o preço de não depender de biblioteca parada — e o card pediu
  exatamente essa troca.
- **Não há build nativo na máquina de desenvolvimento** (7 GB, dois OOM-kill em
  2026-12-06). O aceite é por leitura de fonte + compilação isolada do Kotlin
  (`scripts/compila-modulo-nativo.sh`) + sonda estática
  (`scripts/verifica-despertador-nativo.cjs`). Quem afirma "compila inteiro" sem
  isso está chutando: Gradle, merge de manifesto e AAR só em CI ou outra máquina.
- **Dois donos possíveis.** Com o módulo no binário, o `AlarmManager` agenda. Se
  o JS também agendasse a notificação do mesmo alarme, o usuário ouviria dois
  toques sobrepostos. A regra "um dono por plataforma" vive em
  `donoDoAgendamento()` e é cobrada por sonda.
- **`USE_FULL_SCREEN_INTENT` pode ser revogada.** Android 14+ a concede
  automaticamente só a apps de chamada e alarme, e o Play pode revogar. Declarar
  não garante nada — por isso o módulo consulta
  `NotificationManager.canUseFullScreenIntent()` antes de prometer tela cheia.

## Armadilhas que este ADR registra para quem mexer depois

1. **`bypassDnd: true` de app comum é descartado.** AOSP
   `PreferencesHelper.createNotificationChannel`:
   `if (fromTargetApp && !hasDndAccess) channel.setBypassDnd(r.priority == PRIORITY_MAX)`.
   Quem faz o alarme furar o "só alarmes" é `USAGE_ALARM` + `CATEGORY_ALARM` lidos
   por `ZenModeFiltering.isAlarm`. Critério de aceite **não pode exigir**
   `bypassDnd: true` — seria exigir algo que o SO ignora.
2. **URI de arquivo do usuário não entra em canal.** Toda notificação passa por
   `NotificationRecord.visitGrantableUri(sound, …, isSound=true)`; falhando o
   grant, o sistema **troca o som do canal** por `DEFAULT_NOTIFICATION_URI`. No
   canal, só a simbólica é segura. O som escolhido pelo usuário toca pelo
   `MediaPlayer` do serviço, não pelo canal.
3. **Canal é imutável depois de criado** (só `name`/`description` mudam). Mudou
   som ou `usage` ⇒ **id novo** (`-v3`), senão a correção não chega a quem já
   instalou.
4. **Constantes do Android são inlinadas pelo compilador.** `USAGE_ALARM`,
   `TYPE_ALARM` e `CATEGORY_ALARM` **não** aparecem no `.class`; só o valor.
   Asserção sobre o bytecode tem de cobrar a **chamada** (`setUsage`,
   `getDefaultUri`, `setCategory`), não o nome da constante. Foi um falso
   vermelho real neste card.

## Alternativa rejeitada, registrada

Híbrido com `@notifee/react-native` (canal do expo + notificação do notifee).
Mais curto em código (~1 dia a menos), mais caro em manutenção, e falha nos
critérios 1, 2 e 5 acima. Fica registrado como a opção que **não** foi escolhida
e por quê.

## Verificação deste ADR

- `scripts/verifica-despertador-nativo.cjs` — lê o módulo e cobra cada requisito.
- `scripts/compila-modulo-nativo.sh` — compila o Kotlin de verdade e exige os
  símbolos do requisito no bytecode.
- `scripts/controle-negativo-modulo.cjs` — muta o módulo numa cópia e exige que o
  gate fique vermelho em cada requisito. Sem isto, um gate que nunca morde não
  prova nada.
