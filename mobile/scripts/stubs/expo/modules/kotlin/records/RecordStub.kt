package expo.modules.kotlin.records

/**
 * STUB DE COMPILAÇÃO — ver `modules/ModuleStub.kt` para o porquê.
 *
 * `Record` é a interface-marcador que o `expo-modules-core` converte a partir do
 * objeto JS, e `@Field` marca cada propriedade convertível. Assinaturas copiadas
 * de `node_modules/expo-modules-core/android/src/main/java/expo/modules/kotlin/records/`:
 * `Record.kt` (interface vazia) e `Field.kt` (anotação `@Target(PROPERTY)`).
 *
 * Sem `@Field`, o campo NÃO chega do JS: o converter percorre as propriedades
 * anotadas. Um record sem a anotação compila e devolve tudo no default — modo de
 * falha silencioso que este stub, sozinho, não pega; quem pega é a sonda de
 * contrato do `scripts/verifica-despertador-nativo.cjs`.
 */
interface Record

@Target(AnnotationTarget.PROPERTY)
@Retention(AnnotationRetention.RUNTIME)
annotation class Field
