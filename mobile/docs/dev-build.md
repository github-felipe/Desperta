# Development build — o único ambiente em que o despertador existe

> **Expo Go não serve para testar o despertador.** Não é limitação de
> configuração nem do aparelho: é o contrato do módulo nativo. Este documento
> explica o mecanismo, ensina o build local do zero e mostra como **provar**
> (sem aparelho) que a permissão de alarme exato entrou no manifesto.

## Por que Expo Go nunca entrega o alarme no horário

O `expo-notifications@58` decide o tipo de agendamento em
`ExpoSchedulingDelegate.setupAlarm()` (Android, Kotlin):

```kotlin
val canScheduleExact = Build.VERSION.SDK_INT < S || alarmManager.canScheduleExactAlarms()
when {
  !canScheduleExact -> AlarmManagerCompat.setAndAllowWhileIdle(...)  // inexato
  alarmClock       -> alarmManager.setAlarmClock(...)                // exato
  else             -> AlarmManagerCompat.setExactAndAllowWhileIdle(...)
}
```

`canScheduleExactAlarms()` lê a permissão do **manifesto do processo**, não do
seu `app.json`. No Expo Go o processo é `host.exp.exponent`, cujo manifesto não
declara `SCHEDULE_EXACT_ALARM`. O `app.json` do Desperta declara — mas isso só
entra no manifesto de um **build nativo**. Resultado medido (sonda
`b1_expo_go`, 19 asserções):

| ambiente | `estadoAlarmeExato()` | `delivery` do trigger |
| :--- | :--- | :--- |
| Expo Go, módulo nativo ausente | `desconhecido` | `bestEffort` |
| Expo Go, módulo presente, host sem a permissão | `negado` | `bestEffort` |
| **development build, com permissão** | `concedido` | **`alarmClock`** |
| development build, Android 14 sem conceder | `negado` | `bestEffort` |

Sob Doze, `bestEffort` (`setAndAllowWhileIdle`) atrasa **minutos**; em fabricante
agressivo (Xiaomi, Samsung, Oppo) pode não entregar até o desbloqueio. Para um
alarme de 07:00 isso é "não despertou". O app **sabe** disso e mostra a faixa
"Este aparelho não informa se o alarme exato está liberado" — no Expo Go ela é
permanente e nenhum ajuste no aparelho a resolve.

O que o Expo Go **continua** servindo: iterar UI, navegação, formulários e
consumo da API. Use-o para isso, sabendo que o banner de alarme exato ali é
esperado (estado `desconhecido`), não um defeito a investigar.

## Pré-requisitos do build local (verificados nesta máquina)

| Ferramenta | Como conferir | Observação |
| :--- | :--- | :--- |
| Node.js 22.13+ | `node -v` | mesma exigência do SDK 58 |
| **JDK 17+ com `javac`** | `java -version` **e** `which javac` | JRE sozinho **não compila** — ver armadilhas |
| Android SDK | `ls "$ANDROID_HOME/platforms"` | precisa de `platform-tools`, um `platforms/android-*` e `build-tools` |
| `adb` | `adb devices` | aparelho com depuração USB, ou emulador |

Se `ANDROID_HOME` não estiver no ambiente, crie `mobile/android/local.properties`
com `sdk.dir=/caminho/do/Sdk`. Esse arquivo é local e não se versiona.

> **Não precisa** de Android Studio completo: `sdkmanager` + `platform-tools`
> bastam. Precisa de **Xcode** só para iOS, e ele exige macOS.

## Passo a passo

1. **Configure a API** — `cp .env.example .env` e ajuste `EXPO_PUBLIC_API_URL`
   (celular físico: `http://<IP-da-sua-máquina>:8080`; emulador Android:
   `http://10.0.2.2:8080`).

2. **Decida o `android.package` antes do primeiro build.** Hoje o `app.json`
   não tem `android.package`, então o CLI pergunta e **grava a resposta**. Sem
   decidir, cada dev escolhe um id e o aparelho passa a ter dois apps distintos
   com o mesmo nome — e a permissão concedida a um não vale para o outro.

3. **Compile e instale:**

   ```bash
   cd mobile
   npx expo run:android --device   # sem --device, usa o emulador aberto
   ```

   A primeira execução roda `expo prebuild` (gera `android/`, ignorado pelo
   Git), compila com o Gradle e instala. Compilar do zero leva minutos; as
   seguintes são incrementais.

4. **Depois do primeiro build, `npx expo start` basta** para mudanças de
   JavaScript/TypeScript: o Metro serve o bundle novo para o app já instalado.
   Recompile (`npx expo prebuild --clean && npx expo run:android`) quando mudar
   `app.json`, instalar biblioteca com código nativo ou trocar a versão do SDK.

5. **Conceda "Alarmes e lembretes"** se o app pedir: Ajustes → Apps → Desperta →
   **Alarmes e lembretes** (ou o botão **Permitir** da faixa). Com
   `USE_EXACT_ALARM` declarado (ver abaixo) a concessão é automática na
   instalação no Android 13+.

## Provar que é build nativo — 5 segundos, no app

A faixa abaixo do cabeçalho é o diagnóstico:

| o que aparece | significa |
| :--- | :--- |
| "Este aparelho não informa se o alarme exato está liberado" | **está no Expo Go** (ou build sem o módulo). Build nativo resolve; ajuste de aparelho não. |
| "Alarme exato desativado no sistema" + **Permitir** | build nativo, falta a permissão (Android 12/12L revogado, ou 14+ sem `USE_EXACT_ALARM`) |
| nenhuma faixa | permissão OK — qualquer atraso agora é a camada do som/canal, não a da entrega |

## Provar que a permissão entrou no manifesto — sem aparelho

O `expo config --type introspect` mostra a **intenção** do config. Quem decide o
manifesto final é o **merge do Gradle**. Para ver o que vai de fato para o APK:

```bash
cd mobile
npx expo prebuild --platform android --no-install
cd android && ./gradlew :app:processDebugMainManifest
grep -E "USE_EXACT_ALARM|SCHEDULE_EXACT_ALARM" \
  app/build/intermediates/merged_manifest/debug/processDebugMainManifest/AndroidManifest.xml
```

Saída esperada (as duas permissões — ver "Alarme exato: por que as duas"):

```text
<uses-permission android:name="android.permission.USE_EXACT_ALARM"/>
<uses-permission android:name="android.permission.SCHEDULE_EXACT_ALARM"/>
```

Esse alvo do Gradle **não compila Java**, então funciona até numa máquina sem
`javac` — é o check certo para CI. O APK completo (`assembleDebug`) exige o JDK
completo.

## Alarme exato: por que as duas permissões

| permissão | concedida | revogável | para quê |
| :--- | :--- | :--- | :--- |
| `USE_EXACT_ALARM` (API 33+) | na instalação | **não** | app cujo propósito é despertador/calendário — elimina o prompt |
| `SCHEDULE_EXACT_ALARM` (API 31+) | pelo usuário | sim | Android 12/12L, onde `USE_EXACT_ALARM` ainda não existe |

Declarar só `USE_EXACT_ALARM` deixaria **Android 12 e 12L sem alarme exato
nenhum** (a permissão não existe antes da API 33) — regressão silenciosa.
Declarar só `SCHEDULE_EXACT_ALARM` é o estado anterior: no Android 14+ a
permissão nasce negada e todo usuário novo depende do botão **Permitir**. As
duas juntas cobrem a faixa inteira; a UI de pedido continua existindo como
caminho de recuperação para quem revogar em 12/12L.

`USE_EXACT_ALARM` é a permissão **primária** aqui, e a doc oficial diz isso sem
rodeio: *"Calendar and alarm clock apps should declare `USE_EXACT_ALARM`"*
(`developer.android.com/develop/background-work/services/alarms`). Ela é
concedida na instalação e não é revogável, então o caminho feliz
(Android 13+) não tem prompt, não tem "usuário negou" e não tem degradação
silenciosa. `SCHEDULE_EXACT_ALARM` fica como segunda declaração **só** porque
`USE_EXACT_ALARM` não existe antes da API 33.

`USE_EXACT_ALARM` está sujeita a política do Google Play: só pode ir para a loja
quem se qualifica como app de despertador/calendário — o Desperta se qualifica
pelo próprio propósito do produto.

## EAS Build (sem toolchain local)

O repositório **não tem `eas.json`**, então o primeiro build na nuvem exige
configuração:

```bash
cd mobile
npx eas-cli@latest build:configure     # cria eas.json; escolha o perfil development
npx eas-cli@latest build --profile development --platform android
```

Requer conta Expo. Este caminho **não foi executado** nesta máquina (sem conta);
o caminho local do passo 3 foi verificado até o ponto em que a máquina permite —
ver "O que foi executado aqui" abaixo.

## Armadilhas já pagas

- **JDK sem `javac` engole o build com uma mensagem enganosa.** Um ambiente com
  só o JRE falha em `:app:assembleDebug` com
  `Toolchain installation '/usr/lib/jvm/java-25-openjdk' does not provide the
  required capabilities: [JAVA_COMPILER]`. Não é problema de Gradle nem de
  versão do AGP: falta o `javac`. Confirme com `which javac` **antes** de
  culpar o projeto.
- **`expo prebuild` reescreve o `app.json`.** Ele acrescenta o
  `android.package` escolhido e sincroniza permissões de plugins na lista
  `android.permissions`. Rode `git diff mobile/app.json` e commite a mudança de
  propósito; não a deixe entrar de carona.
- **`android/` e `ios/` são gerados.** Estão no `.gitignore` e não se editam à
  mão: configure em `app.json` e config plugins. `prebuild --clean` apaga e
  regenera.
- **`expo-dev-client` não está instalado.** Não é obrigatório: o build de debug
  funciona com `npx expo run:android` + `npx expo start`. Instale-o
  (`npx expo install expo-dev-client`) só se quiser a tela de launcher para
  alternar entre servidores de desenvolvimento.

## O que só o aparelho prova

Doze real, OEM agressivo e `alarmClock` de ponta a ponta. Nenhum harness em Node
substitui isso — ele mede o **contrato** (o que o app pede ao sistema), não o que
o SO faz com o pedido.

Roteiro de 5 minutos, com o build já instalado:

1. **Agende um alarme para 2 minutos à frente** e deixe o celular **parado, com a
   tela apagada e sem carregador** — Doze só entra sem carga.
2. Cronometre o atraso:
   - tocou em **≤10 s** → entrega exata OK;
   - tocou com **1–15 min** de atraso → `bestEffort` sob Doze (a permissão não
     está em vigor: confira a faixa do passo anterior);
   - **não tocou** e apareceu só na gaveta depois → o OEM matou o alarme; libere
     o app da otimização de bateria nas configurações do fabricante.
3. Com o alarme tocando, **não toque na tela**: conte quantos segundos o som
   dura. Parar em ~2 s é a camada de som/canal, não a de entrega.

## O que foi executado aqui

Honestidade sobre o alcance desta verificação, para ninguém confundir "documentado"
com "reproduzido":

| passo | executado nesta máquina | como |
| :--- | :--- | :--- |
| `expo prebuild --platform android` gera `android/` com as duas permissões | **sim** | `android/app/src/main/AndroidManifest.xml` |
| merge do Gradle põe as duas no manifesto final | **sim** | `:app:processDebugMainManifest` → `BUILD SUCCESSFUL` |
| `assembleDebug` / instalar o APK | **não** — falta `javac` | JDK 25 desta máquina é só JRE (ver armadilhas) |
| `npx expo run:android` de ponta a ponta | **não** | depende do item anterior |
| `eas build` | **não** | sem conta Expo e sem `eas.json` no repo |

Ou seja: a parte que este documento afirma sobre **manifesto** é medida; a parte
sobre **entrega em aparelho** continua sendo o roteiro acima, no device de quem
for testar.
