#!/usr/bin/env bash
# Compila o módulo Kotlin local SEM Gradle.
#
# POR QUE ISSO EXISTE: nesta máquina não se roda Gradle nem `expo prebuild`
# (7 GB de RAM, dois OOM-kill em 2026-12-06 — ver docs/dev-build.md e o card
# B1-F). Sem compilar, "o módulo está pronto" seria afirmação sem prova: o modo
# de falha de Kotlin sem compilador (`Function` resolvendo para a interface
# errada, `Record` sem `@Field`, import ausente, API que não existe no SDK alvo)
# só aparece no build de quem tem RAM — 20 minutos depois.
#
# COMO: o compilador do Kotlin roda isolado (sem daemon) contra o `android.jar`
# da plataforma 37 e contra STUBS fiéis do `expo-modules-core` (assinaturas
# copiadas da fonte instalada, ver scripts/stubs/ExpoStubs.kt). O core real não
# compila fora do Gradle — depende de React/JNI — e compilá-lo aqui arrastaria
# 1292 erros que não são do módulo.
#
# O QUE ELE PROVA: o módulo compila, e todas as APIs nativas que ele usa
# existem no SDK alvo (setFullScreenIntent, setCategory, setAlarmClock,
# canUseFullScreenIntent, MediaPlayer em loop, startForeground com tipo).
#
# O QUE ELE NÃO PROVA: que o Gradle resolve as dependências, que o AAR é
# montado e que o manifesto funde. Isso é build nativo — CI/outra máquina.
#
# Uso: bash scripts/compila-modulo-nativo.sh [dir-de-saida]
#
# CÓDIGOS DE SAÍDA — a distinção é o que separa "não deu para provar" de
# "provou e reprovou". Quem consome este script (verificar.cjs, o controle
# negativo, o CI) NÃO pode tratar os dois como a mesma coisa:
#   0  o módulo compilou e as APIs do requisito estão no bytecode
#   1  o módulo NÃO compilou, ou uma API do requisito não está no bytecode
#   3  NÃO FOI POSSÍVEL PROVAR: falta android.jar/kotlinc/artefato no cache.
#      É "pulado", nunca "verde" — e nunca "reprovado por defeito".
# O 3 existe porque antes os dois casos saíam como 2 e o controle negativo
# aprovava um gate que não tinha rodado (defeito encontrado no CI).
set -uo pipefail

RAIZ="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MODULO="$RAIZ/modules/som-do-sistema/android/src/main/java"
# Diretório do PACOTE: onde os `.kt` moram de fato. O Kotlin exige que o caminho
# case com o `package`, então algumas asserções precisam apontar para cá e não
# para a raiz dos fontes.
PACOTE="$MODULO/expo/modules/somdosistema"
STUBS="$RAIZ/scripts/stubs"
SAIDA="${1:-$(mktemp -d)}"

ANDROID_JAR="${ANDROID_JAR:-$HOME/Android/Sdk/platforms/android-37.0/android.jar}"
CACHE="${GRADLE_CACHE:-$HOME/.gradle/caches/modules-2/files-2.1}"

# cache de dependências baixadas (quando não há cache do Gradle)
DEP_CACHE="${DEP_CACHE:-${TMPDIR:-/tmp}/desperta-deps}"

# Endereço Maven Central de cada artefato. Mantido em tabela explícita para o
# download ser reprodutível: versão pinada, não "+" nem "latest".
# Devolve "BASE|caminho-do-artefato". AndroidX NAO esta no Maven Central -
# fica em dl.google.com/dl/android/maven2. Usar o repositorio errado da
# 404 e o gate pulava por dependencia "ausente" que existe.
maven_url() {
  case "$1" in
    kotlin-compiler-embeddable-2*.jar) echo "CENTRAL|org/jetbrains/kotlin/kotlin-compiler-embeddable/2.2.0/kotlin-compiler-embeddable-2.2.0.jar" ;;
    kotlin-stdlib-2*.jar)              echo "CENTRAL|org/jetbrains/kotlin/kotlin-stdlib/2.2.0/kotlin-stdlib-2.2.0.jar" ;;
    kotlin-reflect-2*.jar)             echo "CENTRAL|org/jetbrains/kotlin/kotlin-reflect/2.2.0/kotlin-reflect-2.2.0.jar" ;;
    kotlin-script-runtime-2*.jar)      echo "CENTRAL|org/jetbrains/kotlin/kotlin-script-runtime/2.2.0/kotlin-script-runtime-2.2.0.jar" ;;
    kotlin-daemon-embeddable-2*.jar)   echo "CENTRAL|org/jetbrains/kotlin/kotlin-daemon-embeddable/2.2.0/kotlin-daemon-embeddable-2.2.0.jar" ;;
    kotlinx-coroutines-core-jvm-*.jar) echo "CENTRAL|org/jetbrains/kotlinx/kotlinx-coroutines-core-jvm/1.8.0/kotlinx-coroutines-core-jvm-1.8.0.jar" ;;
    annotations-13*.jar)               echo "CENTRAL|org/jetbrains/annotations/13.0/annotations-13.0.jar" ;;
    annotations-23*.jar)               echo "CENTRAL|org/jetbrains/annotations/23.0.0/annotations-23.0.0.jar" ;;
    annotation-jvm-1.9.1.jar)          echo "GOOGLE|androidx/annotation/annotation-jvm/1.9.1/annotation-jvm-1.9.1.jar" ;;
    core-1.*.aar)                      echo "GOOGLE|androidx/core/core/1.13.1/core-1.13.1.aar" ;;
    *) echo "" ;;
  esac
}

# Resolve um artefato: cache do Gradle -> cache de download -> Maven Central.
# Só devolve 3 (não determinável) quando o download TAMBÉM falha — com rede, o
# gate roda em qualquer máquina limpa; sem rede e sem cache, é PULADO honesto.
pegar() {
  local padrao="$1" achado url destino
  achado="$(find "$CACHE" -name "$padrao" 2>/dev/null | head -1)"
  if [ -n "$achado" ]; then printf '%s' "$achado"; return 0; fi

  achado="$(find "$DEP_CACHE" -name "$padrao" 2>/dev/null | head -1)"
  if [ -n "$achado" ]; then printf '%s' "$achado"; return 0; fi

  receita="$(maven_url "$padrao")"
  if [ -z "$receita" ]; then
    echo "ERRO: sem receita de download para '$padrao'" >&2
    return 1
  fi
  base="${receita%%|*}"; url="${receita#*|}"
  case "$base" in
    GOOGLE)  repo="https://dl.google.com/dl/android/maven2" ;;
    *)       repo="https://repo1.maven.org/maven2" ;;
  esac

  mkdir -p "$DEP_CACHE"
  destino="$DEP_CACHE/$(basename "$url")"
  echo "baixando $(basename "$url") de $base" >&2
  if curl -fsSL --retry 3 --max-time 120 "$repo/$url" -o "$destino.part" 2>/dev/null; then
    mv "$destino.part" "$destino"
    printf '%s' "$destino"; return 0
  fi
  rm -f "$destino.part" 2>/dev/null
  echo "PULADO: '$padrao' não está no cache e o Maven Central não respondeu" >&2
  return 1
}

SEM_DEPENDENCIA=3

if [ ! -f "$ANDROID_JAR" ]; then
  echo "PULADO: android.jar não encontrado em $ANDROID_JAR" >&2
  echo "        exporte ANDROID_JAR=/caminho/platforms/android-NN/android.jar" >&2
  exit $SEM_DEPENDENCIA
fi
if [ ! -d "$MODULO" ]; then
  echo "ERRO: fonte do módulo não encontrada em $MODULO" >&2
  exit 1
fi

COMPILADOR="$(pegar 'kotlin-compiler-embeddable-2*.jar')" || exit $SEM_DEPENDENCIA
STDLIB="$(pegar 'kotlin-stdlib-2*.jar')" || exit $SEM_DEPENDENCIA
REFLECT="$(pegar 'kotlin-reflect-2*.jar')" || exit $SEM_DEPENDENCIA
SCRIPTS="$(pegar 'kotlin-script-runtime-2*.jar')" || exit $SEM_DEPENDENCIA
DAEMON="$(pegar 'kotlin-daemon-embeddable-2*.jar')" || exit $SEM_DEPENDENCIA
COROUTINES="$(pegar 'kotlinx-coroutines-core-jvm-*.jar')" || exit $SEM_DEPENDENCIA
ANOTACOES="$(pegar 'annotations-23*.jar')" || exit $SEM_DEPENDENCIA

STAGING="$(mktemp -d)"
trap 'rm -rf "$STAGING"' EXIT

# androidx.core (NotificationCompat) e androidx.annotation (@RequiresApi) vêm do
# cache do Gradle — um como AAR, o outro como jar.
for padrao in 'core-1.*.aar'; do
  caminho="$(pegar "$padrao")" || continue
  destino="$STAGING/$(basename "$caminho" .aar)"
  mkdir -p "$destino"
  if (cd "$destino" && unzip -qo "$caminho" classes.jar 2>/dev/null) && [ -f "$destino/classes.jar" ]; then
    echo "dependência: $(basename "$caminho")"
  fi
done
CP_DEPS="$ANDROID_JAR:$STDLIB:$ANOTACOES"
for jar in "$STAGING"/*/classes.jar; do
  [ -f "$jar" ] && CP_DEPS="$CP_DEPS:$jar"
done
# `@RequiresApi` mora no artefato `androidx.annotation:annotation-jvm`, que o
# `core` publica como dependência transitiva (Maven não entrega transitivos para
# este script, então vai explícito).
ANNOTATION_JAR="$(pegar 'annotation-jvm-1.9.1.jar')" && CP_DEPS="$CP_DEPS:$ANNOTATION_JAR"

COMPILADOR_CP="$COMPILADOR:$STDLIB:$REFLECT:$SCRIPTS:$DAEMON:$COROUTINES:$ANOTACOES"

echo "=== compilando módulo ($(find "$MODULO" -name '*.kt' | wc -l) arquivos + stubs) ==="
FONTES="$(find "$MODULO" -name '*.kt' | tr '\n' ' ')$(find "$STUBS" -name '*.kt' 2>/dev/null | tr '\n' ' ')"
# shellcheck disable=SC2086
timeout 600 java -Xmx1500m -cp "$COMPILADOR_CP" \
  org.jetbrains.kotlin.cli.jvm.K2JVMCompiler \
  -no-stdlib -nowarn \
  -cp "$CP_DEPS" \
  -d "$SAIDA" \
  $FONTES >"$STAGING/saida.log" 2>&1
STATUS=$?

if [ "$STATUS" -ne 0 ]; then
  grep -E 'error:' "$STAGING/saida.log" | head -30
  echo "FALHA: módulo não compilou (exit $STATUS)"
  exit "$STATUS"
fi

echo "OK: módulo compilou — $(find "$SAIDA" -name '*.class' | wc -l) classes em $SAIDA"

# --- Prova POSITIVA de que as APIs do requisito estão no bytecode gerado -----
# Compilar não basta: uma chamada trocada por outra AINDA compila. O que se
# cobra aqui são os SÍMBOLOS da API do requisito no que acabou de ser compilado
# — mesmo padrão de controle do resto da suíte.
#
# CUIDADO APRENDIDO AQUI: constantes `static final` do Android (`USAGE_ALARM`,
# `TYPE_ALARM`, `CATEGORY_ALARM`, `IMPORTANCE_HIGH`) são INLINADAS pelo
# compilador — o nome NÃO existe no `.class`, só o valor. Cobrar o nome dava
# "FALHA" em código correto. A asserção que vale é a CHAMADA (`setUsage`,
# `getDefaultUri`, `setCategory`), porque método não se inlina.
echo
echo "=== símbolos do requisito no bytecode ==="
FALHAS_SIMBOLO=0
procurar() {
  local simbolo="$1" rotulo="$2"
  if grep -rqa -- "$simbolo" "$SAIDA"; then
    echo "OK    $rotulo"
  else
    echo "FALHA $rotulo — '$simbolo' não aparece nas classes compiladas"
    FALHAS_SIMBOLO=$((FALHAS_SIMBOLO + 1))
  fi
}
proibido() {
  local simbolo="$1" rotulo="$2"
  if grep -rqa -- "$simbolo" "$SAIDA"; then
    echo "FALHA $rotulo — '$simbolo' aparece nas classes compiladas"
    FALHAS_SIMBOLO=$((FALHAS_SIMBOLO + 1))
  else
    echo "OK    $rotulo"
  fi
}

# R-c — tela cheia no disparo, com categoria de alarme.
procurar 'setFullScreenIntent'                   'R-c setFullScreenIntent no disparo'
procurar 'setCategory'                           'R-c setCategory (a categoria é o que ZenModeFiltering lê)'
# R-b — canal com atributos de alarme.
#
# Cobrado na FONTE do canal, e não no bytecode: `setSound` também aparece no
# builder da notificação (`NotificacaoDeAlarme`), então um grep global fica verde
# mesmo com o CANAL sem som — que é justamente o defeito ("o despertador toca,
# mas no som padrão de notificação"). O requisito é do canal, e a asserção
# também tem de ser.
if grep -q 'setSound(.*atributosDeAlarme()' "$PACOTE/Canais.kt" 2>/dev/null; then
  echo "OK    R-b setSound(uri, atributosDeAlarme()) no canal"
else
  echo "FALHA R-b o canal não liga som + atributos de alarme juntos"
  FALHAS_SIMBOLO=$((FALHAS_SIMBOLO + 1))
fi
if grep -q 'setUsage(AudioAttributes.USAGE_ALARM)' "$PACOTE/Canais.kt" 2>/dev/null; then
  echo "OK    R-b setUsage(USAGE_ALARM) — volume de despertador"
else
  echo "FALHA R-b o canal não pede USAGE_ALARM (tocaria no volume de notificação)"
  FALHAS_SIMBOLO=$((FALHAS_SIMBOLO + 1))
fi
if grep -q 'setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)' "$PACOTE/Canais.kt" 2>/dev/null; then
  echo "OK    R-b setContentType(SONIFICATION)"
else
  echo "FALHA R-b o canal não declara CONTENT_TYPE_SONIFICATION"
  FALHAS_SIMBOLO=$((FALHAS_SIMBOLO + 1))
fi
# R-e — som de alarme DO APARELHO: a simbólica, resolvida pelo SO no toque.
procurar 'getDefaultUri'                         'R-e RingtoneManager.getDefaultUri (simbólica)'
# A "actual" existe no módulo, mas só para PERGUNTAR se o aparelho tem alarme
# (`temAlarmePadrao`). Ela NÃO pode virar o som de um canal nem o dataSource do
# loop: isso congelaria o toque de hoje e o usuário não teria como consertar
# trocando o som no relógio do celular. Cobrado no FONTE, porque no bytecode os
# dois usos são a mesma chamada.
if grep -rn 'getActualDefaultRingtoneUri' "$PACOTE" \
   | grep -v '^.*://' \
   | grep -Ev 'fun temAlarmePadrao|!= null|== null|/\*|\* ' \
   | grep -q .; then
  echo "FALHA R-e som do canal/loop vem da simbólica, não da 'actual'"
  grep -rn 'getActualDefaultRingtoneUri' "$PACOTE" | head -3
  FALHAS_SIMBOLO=$((FALHAS_SIMBOLO + 1))
else
  echo "OK    R-e a 'actual' só responde 'existe alarme?', nunca alimenta canal/loop"
fi
# Loop com o app morto. A asserção ingênua (`grep isLooping`) é FALSA: o defeito
# — o som toca uma vez e para — se escreve `isLooping = false`, que contém a
# mesma string e passaria verde. O que se cobra é o LIGAMENTO: a chamada
# `setLooping` no bytecode (o Kotlin `isLooping = true` vira `setLooping(true)`)
# E a ausência do desligamento explícito no fonte.
procurar 'setAudioAttributes'                    'loop no volume de alarme (MediaPlayer nativo, não expo-audio)'
if ! grep -rqa 'setLooping' "$SAIDA"; then
  echo "FALHA loop do som com o app morto — nenhum setLooping no bytecode"
  FALHAS_SIMBOLO=$((FALHAS_SIMBOLO + 1))
elif grep -rq 'isLooping *= *false' "$PACOTE"; then
  echo "FALHA loop do som com o app morto — o fonte desliga o loop (isLooping = false)"
  FALHAS_SIMBOLO=$((FALHAS_SIMBOLO + 1))
else
  echo "OK    loop do som com o app morto (setLooping ligado, nada desliga)"
fi
procurar 'setDataSource'                         'loop toca uma URI de verdade (canal/MediaProvider)'
# Sobrevivência ao processo + alarme exato.
procurar 'startForeground'                       'serviço em primeiro plano (sobrevive ao processo)'
procurar 'setAlarmClock'                         'disparo exato no horário'
procurar 'canUseFullScreenIntent'                'consulta da permissão de tela cheia (14+)'
procurar 'canScheduleExactAlarms'                'estado do alarme exato'

echo
if [ "$FALHAS_SIMBOLO" -eq 0 ]; then
  echo ">>> 0 falha(s) — módulo compila e cobre os símbolos do requisito"
  exit 0
fi
echo ">>> $FALHAS_SIMBOLO símbolo(s) do requisito ausentes"
exit 1
