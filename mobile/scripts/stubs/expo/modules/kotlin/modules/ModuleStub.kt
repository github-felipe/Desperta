package expo.modules.kotlin.modules

/**
 * STUB DE COMPILAÇÃO — não é código de produção, não vai para o APK.
 *
 * Existe para `scripts/compila-modulo-nativo.sh`: nesta máquina não se roda
 * Gradle (7 GB, dois OOM-kill em 2026-12-06), e sem compilar o módulo não teria
 * como ser validado antes do CI. O `expo-modules-core` real não compila fora do
 * Gradle (depende de React/JNI — 1292 erros em 86 arquivos), então sua API é
 * reproduzida aqui.
 *
 * ## Fidelidade — este é o ponto
 *
 * Assinaturas copiadas da fonte instalada em
 * `node_modules/expo-modules-core/android/src/main/java/expo/modules/kotlin/`:
 *
 * - `modules/Module.kt:64` — `abstract fun definition(): ModuleDefinitionData`
 * - `modules/Module.kt:68` — `inline fun Module.ModuleDefinition(block:
 *   ModuleDefinitionBuilder.() -> Unit): ModuleDefinitionData`. É por isso que
 *   `override fun definition() = ModuleDefinition { … }` compila: a chamada
 *   resolve para esta EXTENSÃO com receiver `Module`, não para um construtor.
 * - `objects/ObjectDefinitionBuilder.kt:105-240` — as sobrecargas de `Function`
 *   e `AsyncFunction`. A da aridade zero vem em DOIS sabores no original: uma
 *   `inline fun (…) body: () -> Any?` marcada `@JvmName("FunctionWithoutArgs")`
 *   e as `<reified R>`, `<reified R, reified P0>`, … O `@JvmName` não é
 *   cosmético: sem ele as duas têm a mesma assinatura JVM
 *   (`Function(String; Function0)`) e o compilador para em "platform
 *   declaration clash".
 * - `modules/ModuleDefinitionBuilder.kt:73` — `fun Name(name: String)`
 *
 * ## Tropeços já pagos (para o próximo não repetir)
 *
 *  1. `class ModuleDefinition` (construtora) em vez da EXTENSÃO com receiver
 *     `Module` → `Function` cai em `kotlin.Function` e dá 26 erros.
 *  2. `Module` declarado `class` (final) → `class SomDoSistemaModule : Module()`
 *     falha com "this type is final". No original é `abstract class`.
 *  3. sobrecargas só com `Any?`, sem `reified` → 24 erros de ambiguidade;
 *     sobrecargas com `reified` mas SEM `@JvmName` na de aridade zero →
 *     "platform declaration clash".
 *
 * Nenhum dos três era defeito do módulo — todos eram do stub. É exatamente o
 * custo de substituir uma dependência real, e vale registrar porque o próximo a
 * tocar aqui corre o mesmo risco.
 *
 * ## O que o stub NÃO prova
 *
 * Que o `expo-modules-core` carrega o módulo em runtime (registry, JNI,
 * conversão de `Record`). Isso é build nativo.
 */

/** No original é `abstract class Module : AppContextProvider`. */
abstract class Module {
  val appContext: AppContext = AppContext()

  abstract fun definition(): ModuleDefinitionData
}

/** O tipo que `definition()` devolve no original. */
class ModuleDefinitionData

/** Contexto do app: o único membro usado pelo módulo é `reactContext`. */
class AppContext {
  val reactContext: android.content.Context? = null
}

/** Receiver do DSL: `Name`, `Function`, `AsyncFunction` e `Events` moram aqui. */
class ModuleDefinitionBuilder {
  fun Name(name: String) {}

  // --- Function: aridade zero, sabor concreto (assim no original) ---
  @JvmName("FunctionWithoutArgs")
  inline fun Function(name: String, crossinline body: () -> Any?) {
    body()
  }

  // --- Function: aridade zero e com parâmetros, sabor reificado ---
  inline fun <reified R> Function(name: String, crossinline body: () -> R) {
    body()
  }

  inline fun <reified R, reified P0> Function(name: String, crossinline body: (p0: P0) -> R) {}

  inline fun <reified R, reified P0, reified P1> Function(
    name: String,
    crossinline body: (p0: P0, p1: P1) -> R
  ) {}

  inline fun <reified R, reified P0, reified P1, reified P2> Function(
    name: String,
    crossinline body: (p0: P0, p1: P1, p2: P2) -> R
  ) {}

  inline fun <reified R, reified P0, reified P1, reified P2, reified P3> Function(
    name: String,
    crossinline body: (p0: P0, p1: P1, p2: P2, p3: P3) -> R
  ) {}

  // --- AsyncFunction: mesma escada ---
  @JvmName("AsyncFunctionWithoutArgs")
  inline fun AsyncFunction(name: String, crossinline body: () -> Any?) {
    body()
  }

  inline fun <reified R> AsyncFunction(name: String, crossinline body: () -> R) {
    body()
  }

  inline fun <reified R, reified P0> AsyncFunction(name: String, crossinline body: (p0: P0) -> R) {}

  inline fun <reified R, reified P0, reified P1> AsyncFunction(
    name: String,
    crossinline body: (p0: P0, p1: P1) -> R
  ) {}

  inline fun <reified R, reified P0, reified P1, reified P2> AsyncFunction(
    name: String,
    crossinline body: (p0: P0, p1: P1, p2: P2) -> R
  ) {}

  inline fun <reified R, reified P0, reified P1, reified P2, reified P3> AsyncFunction(
    name: String,
    crossinline body: (p0: P0, p1: P1, p2: P2, p3: P3) -> R
  ) {}

  fun Events(vararg events: String) {}
}

/**
 * A entrada do DSL — `inline` como no original, para a lambda poder usar
 * `return@Function` e afins.
 */
inline fun Module.ModuleDefinition(block: ModuleDefinitionBuilder.() -> Unit): ModuleDefinitionData {
  ModuleDefinitionBuilder().block()
  return ModuleDefinitionData()
}
