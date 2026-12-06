# Desperta — app mobile

App React Native (Expo SDK 58 + TypeScript) do Desperta. O despertador só para
quando os desafios configurados forem resolvidos.

Para a visão do projeto inteiro (API em Go, deploy na AWS, licença), leia o
[README da raiz](../README.md). Este documento cobre só o app.

## Rodar

O app é um **despertador**: parte do produto só existe em um **development
build**. Expo Go serve para iterar UI, mas **não** entrega alarme no horário
(explicação e guia em [docs/dev-build.md](docs/dev-build.md)).

Pré-requisitos: **Node.js 22.13+** (ou 24.3+, 26+) e um **development build**
no celular — `npx expo run:android` (compila na sua máquina) ou
`eas build --profile development`. Em iOS, `npx expo run:ios`.

```bash
cd mobile
cp .env.example .env
npm ci
npx expo run:android --device   # primeira vez: gera android/, compila e instala
npx expo start                  # depois disso, só para JS/TS
```

> **Expo Go não serve para testar o despertador.** O processo do Expo Go é
> `host.exp.exponent`, cujo manifesto não declara `SCHEDULE_EXACT_ALARM`. O
> `expo-notifications` consulta `canScheduleExactAlarms()` no **manifesto do
> processo** e, sem ela, agenda em `bestEffort`: sob Doze o toque atrasa minutos
> (ou não toca até o desbloqueio, em OEM agressivo). Declarar a permissão no
> `app.json` só tem efeito em build nativo. Detalhes, medição e o passo a passo
> do build estão em [docs/dev-build.md](docs/dev-build.md).
>
> **O sintoma confunde:** a doc do Expo diz que "local notifications remain
> available in Expo Go" — é verdade, e é por isso que engana. A notificação
> **toca**; o que degrada é o *horário*. O usuário não relata "não notificou",
> relata "notificou 12 minutos atrasado" ou "só apareceu na gaveta".

`EXPO_PUBLIC_API_URL` no `.env` precisa apontar para a API Go:

| Onde você está rodando | Valor |
| :--- | :--- |
| Simulador iOS | `http://localhost:8080` |
| Emulador Android | `http://10.0.2.2:8080` |
| Celular físico (development build) | `http://<IP-da-sua-máquina>:8080` |
| API na AWS | a `ApiUrl` devolvida pelo `sam deploy` |

Em celular físico, `localhost` é o próprio celular — é o erro nº 1 de quem está
começando. Descubra seu IP com `hostname -I` (Linux), `ipconfig` (Windows) ou
`ipconfig getifaddr en0` (macOS).

Tudo com prefixo `EXPO_PUBLIC_` entra no bundle do app e é legível no aparelho.
**Nunca coloque segredo nesse arquivo.**

## Estrutura

```text
App.tsx              # sessão, tema e navegação manual entre telas
src/
├── telas/           # TelaLogin, TelaAlarmes, TelaDesafioAlarme
├── componentes/     # Botao, Campo, CabecalhoApp, FormularioAlarme, modais
├── servicos/        # http, agendaLocal, armazenamento, jwt, sons
├── desafios/        # catalogo (configurações) e gerador (questões)
├── api/             # chamadas tipadas por recurso
├── utils/           # formatação de dias/horário e próximo alarme
├── config.ts        # API_URL e ROTAS
├── tipos.ts         # contratos compartilhados com a API
└── tema.ts          # tokens de cor dos temas claro e escuro
scripts/             # verificação sem device
modules/             # módulo nativo local (som-do-sistema): despertador de verdade
app.json             # plugins do Expo e permissões Android
```

**Não existe `src/app/`.** O app não usa Expo Router: a navegação é estado em
`App.tsx`.

### Permissões Android

O app declara o mínimo: agenda exata (nas duas variantes — ver abaixo), vibração,
reinício e o que o player de áudio em segundo plano exige
(`MODIFY_AUDIO_SETTINGS`, `FOREGROUND_SERVICE`,
`FOREGROUND_SERVICE_MEDIA_PLAYBACK` — o despertador toca com a tela bloqueada).
Duas armadilhas custaram permissão sensível no manifesto, e ambas estão travadas
por `android.blockedPermissions` + asserção negativa em `verificar`:

- `expo-audio` liga `android.permission.RECORD_AUDIO` por padrão. O app só
  **toca** áudio (0 arquivos gravam), e `microphonePermission: false` cobre
  apenas o iOS — no Android a chave é `recordAudioAndroid: false`. O par
  `FOREGROUND_SERVICE_MICROPHONE` só entraria com `enableBackgroundRecording`,
  que também não é usado; ambos estão na lista de proibidas do script.
- O template base do Expo (`@expo/config-plugins`, `getAndroidManifestTemplate`)
  grava `SYSTEM_ALERT_WINDOW` e `READ/WRITE_EXTERNAL_STORAGE` em
  `android/app/src/main/`, ou seja, **em release**. Não confunda com a cópia em
  `src/debug/` do React Native: aquela é só o overlay de dev, esta é a mesma
  permissão no manifesto principal. A escolha de áudio personalizado usa
  `DocumentPicker` com `copyToCacheDirectory` (SAF/`ACTION_OPEN_DOCUMENT`), que
  não precisa de storage amplo; o despertador é notificação, não overlay.

Se algum dia uma delas passar a ser necessária, remova-a de `blockedPermissions`
em `app.json` **e** da lista `proibidas` em `scripts/verifica-manifest.cjs`,
documentando o motivo.

### Agenda exata: declarada **e** checada

`SCHEDULE_EXACT_ALARM` no manifesto não é garantia de entrega exata. O
`expo-notifications@58` só chama `AlarmManager.setAlarmClock()` quando
`canScheduleExactAlarms()` é true; sem a permissão o trigger com
`delivery: 'alarmClock'` é **aceito** e entregue como inexato — sem erro, sem
log. No Android 14+ a permissão é negada por padrão em instalação nova, e o
usuário pode revogá-la em "Alarmes e lembretes".

**Pré-requisito que não é opcional: build nativo.** `canScheduleExactAlarms()`
lê o manifesto do **processo**. No Expo Go o processo é `host.exp.exponent`, que
não declara a permissão — o `app.json` deste repo não muda nada ali. Todo teste
de entrega exata exige `npx expo run:android` (ou um APK/EAS build). Guia
completo em [docs/dev-build.md](docs/dev-build.md).

O app declara **as duas** permissões, porque elas cobrem faixas diferentes do
Android:

| permissão | concedida | revogável | cobre |
| :--- | :--- | :--- | :--- |
| `USE_EXACT_ALARM` (API 33+) | na instalação | não | Android 13+ — propósito é despertador, sem prompt |
| `SCHEDULE_EXACT_ALARM` (API 31+) | pelo usuário | sim | Android 12/12L, onde `USE_EXACT_ALARM` não existe |

Declarar só `USE_EXACT_ALARM` deixaria Android 12/12L sem alarme exato nenhum;
declarar só `SCHEDULE_EXACT_ALARM` (o estado anterior) faz toda instalação nova
no Android 14+ nascer negada. As duas juntas cobrem a faixa inteira, e a UI de
pedido continua existindo para quem revogar em 12/12L.

Comportamento do app, em `src/servicos/agendaLocal.ts`:

| Estado | `delivery` pedido | UI |
| :--- | :--- | :--- |
| `concedido` | `alarmClock` (fura Doze/OEM) | nada |
| `negado` | `bestEffort` | banner + botão **Permitir** → `requestExactAlarmPermissionsAsync()` e re-sync |
| `desconhecido` (módulo nativo ausente) | `bestEffort` | banner informativo, sem ação (não manda a uma tela que pode não existir) |

A degradação é **visível**, nunca silenciosa: o sync devolve `entrega` e a tela
mostra o banner. O pedido só acontece por ação do usuário — é um intent de
Settings, não um prompt. Duas armadilhas do SDK cobertas: sem a declaração no
manifesto a chamada rejeita; e se o usuário **revogar** na tela, o Android
reinicia o app e a Promise nunca resolve, então a espera tem prazo (20 s).

### Orçamento de triggers: o teto de 64 **do iOS**

O iOS guarda no máximo **64 notificações locais pendentes** e descarta o
excedente em silêncio. O limite é **por trigger, não por alarme**: um alarme de
7 dias consome 7. O backend aceita 30 alarmes → 30 × 7 = **210**, mais de 3× o
teto. Sem política, o excedente simplesmente não toca.

O teto é **só do iOS** (`Platform.OS === 'ios' ? 56 : Infinity`). No Android não
existe esse limite: cortar em 56 apagaria alarmes válidos em silêncio, e o
sintoma só apareceria em produção, com muitos alarmes.

Política implementada (`planejarTriggers`, função pura):

| Etapa | Regra | Por quê |
| :--- | :--- | :--- |
| 1 | cada alarme ativo recebe a **sua próxima** ocorrência | nenhum alarme fica mudo por causa de um vizinho que usa 7 dias |
| 2 | o resto do orçamento vai para as ocorrências mais próximas, globalmente | os 7 dias de quem toca cedo não engolem o espaço de quem toca tarde |
| limite | **56** triggers no iOS (+ **8** reservados às sonecas); sem teto no Android | abaixo dos 64, com margem para sonecas pendentes |

Escolhemos orçamento fixo em vez de janela deslizante porque os triggers
`WEEKLY`/`DATE` se repetem sozinhos: a agenda não depende de o app abrir para se
renovar, e uma janela em JS precisaria de background task — que o iOS não
garante. O preço: com mais de 30 alarmes de 7 dias, **cada alarme toca na
próxima ocorrência**, mas as ocorrências seguintes são parcialmente cortadas.
Isso é reportado (`cortados`, `alarmesIncompletos`) e a tela avisa com o número
exato de dias sem cobertura.

Números medidos no harness: 30 alarmes × 7 dias → 56 triggers, **0 alarmes
mudos**, 154 ocorrências cortadas (26 alarmes com 2 toques agendados, 4 com 1).
Na árvore anterior o mesmo cenário deixava **22 dos 30 alarmes sem nenhum
trigger**.

## Verificação

```bash
npm run typecheck   # tsc --noEmit, modo strict
npm run verificar   # gerador + agenda/sonecas + módulo nativo + contraste + permissões
npx expo-doctor     # dependências e configuração do Expo
```

`npm run verificar` **não compila nada nativo** — o único passo que materializa
`android/` (4b, prova dos sons em `res/raw`) mora em `npm run verificar:prebuild`,
porque `expo prebuild` derruba máquina de 7 GB com OOM-kill.

`npm run verificar` compila o TypeScript e exercita o código real com
`expo-notifications` e `AsyncStorage` simulados. Ele cobre o que dá para provar
sem aparelho: gerador de desafios sem questões impossíveis, limite de sonecas
persistido, soneca sobrevivendo à sincronização, teto de notificações do iOS,
alarme de ocorrência única sendo reagendado, contraste WCAG dos dois temas e as
permissões do manifesto gerado — nas duas direções: as que precisam existir
(`USE_EXACT_ALARM`, `SCHEDULE_EXACT_ALARM`, `RECEIVE_BOOT_COMPLETED`,
`VIBRATE`) e as que **não podem** existir (sensíveis sem uso: `RECORD_AUDIO`,
`SYSTEM_ALERT_WINDOW`, `READ/WRITE_EXTERNAL_STORAGE`). A lista de permissões
exigidas tem **controle negativo próprio**
(`scripts/controle-negativo-manifesto.cjs`): remove a permissão do introspect
real e exige que o verificador falhe — sem isso, uma lista que perdeu uma
permissão continuaria verde para sempre.

**O passo 4b (`Som do alarme publicado em res/raw`) é opt-in e mora numa bateria
separada.** Ele roda `expo prebuild` de verdade (compilação nativa, ≥1 GB de
RSS), então dividimos a bateria em duas:

```bash
npm run verificar            # tudo que NÃO materializa android/
npm run verificar:prebuild   # só o passo 4b, num PC com memória
```

Sem a segunda, o passo aparece como `PULADO …` no relatório e entra na contagem
de pulados, separada das falhas — o rodapé diz `VERDE PARCIAL — 1 pulado(s)` em
vez de `TUDO VERDE`. Um pulo nunca é confundido com verde. O script isolado
também aceita `VERIFICAR_PREBUILD=1 node scripts/verificar.cjs` (suíte inteira +
4b) e, sem confirmação nenhuma, sai com exit 2 e imprime `PULADO`.

## O módulo nativo do despertador

`modules/som-do-sistema` é um módulo **local** do `expo-modules-core` — o
mecanismo oficial de extensão do Expo, não uma saída pela API crua do SO. Ele
existe porque três requisitos de despertador não têm como ser atendidos pelo
`expo-notifications@58`, e não é questão de configuração: `setFullScreenIntent`
e `CATEGORY_ALARM` não existem no builder da lib (`grep -ri fullscreen` → 0), e
som em loop com o app morto exige processo nativo. A decisão inteira, com os
cinco motivos medidos para **não** usar `@notifee/react-native`, está em
[docs/adr-001-despertador-modulo-local.md](docs/adr-001-despertador-modulo-local.md).

Três coisas que o módulo entrega e que o JS não alcança:

1. **Tela cheia no disparo** — `setFullScreenIntent` + `CATEGORY_ALARM`,
   consultando `canUseFullScreenIntent()` antes (Android 14+ pode negar).
2. **Som contínuo com o app morto** — `BroadcastReceiver` → `Service`
   `mediaPlayback` com `MediaPlayer` em loop e `USAGE_ALARM`.
3. **Som de alarme DO APARELHO** — `RingtoneManager.getDefaultUri(TYPE_ALARM)`,
   a URI **simbólica** (`content://settings/system/alarm_alert`), resolvida pelo
   SO na hora de tocar. A "actual" congelaria o toque de hoje.

`src/servicos/despertadorNativo.ts` é a fronteira: carrega o módulo com
`requireOptionalNativeModule` (num build sem ele — Expo Go, APK antigo — o pior
caso é `null`, não um import quebrado) e decide **um dono por plataforma**. Com
o módulo no binário, quem agenda é o `AlarmManager`; o JS não agenda a
notificação do mesmo alarme, senão o usuário ouve dois toques sobrepostos e o
segundo é impossível de parar.

O gate do módulo tem duas partes e uma prova de que morde:

```bash
bash scripts/compila-modulo-nativo.sh   # compila o Kotlin SEM Gradle (esta máquina não roda Gradle: 7 GB, OOM-kill duplo)
node scripts/verifica-despertador-nativo.cjs   # lê o fonte e cobra cada requisito
node scripts/controle-negativo-modulo.cjs      # muta o módulo numa cópia e exige que o gate fique vermelho
```
O que **não** é coberto e exige device: áudio em modo silencioso/segundo plano,
notificação com o app morto, Doze real e `alarmClock` de ponta a ponta. E o
`introspect` **não** é o manifesto final: ele reflete a intenção dos config
plugins; o que vai para o APK é o merge do Gradle
(`android/app/build/intermediates/merged_manifest/...`). O comando para conferir
o merged manifest está em [docs/dev-build.md](docs/dev-build.md).

Não há ESLint configurado. Para adotar: `npx expo lint` em um PR separado.

## Convenções

- Toda cor vem de `useTema()` (`src/tema.ts`) — nunca hex literal numa tela.
  `borda` é divisória decorativa; `bordaControle` é limite de controle (≥3:1).
- Alvos de toque têm 48×48 na geometria: no React Native `hitSlop` não passa do
  View pai, então não dá para confiar nele para atingir o mínimo.
- Use `minHeight` (nunca `height` fixo) em tudo que contém texto, e nunca
  `allowFontScaling={false}`.
- Notificações são canceladas por id (`servicos/agendaLocal.ts` mantém o
  registro). Não reintroduza `cancelAllScheduledNotificationsAsync`: ele apaga
  sonecas pendentes.

Para convenções voltadas a agentes de IA, veja [AGENTS.md](AGENTS.md).
