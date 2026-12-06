import { NativeModule, registerWebModule } from 'expo';

/**
 * O módulo não existe na web — e a web não tem despertador.
 *
 * Devolver um objeto que LANÇA em vez de um módulo vazio: uma função ausente
 * aqui vira `TypeError: not a function` no meio do sync de alarmes, com uma
 * mensagem que não diz nada. Um erro nomeado diz o que aconteceu e para onde
 * olhar.
 */
class SomDoSistemaModule extends NativeModule<{}> {}

export default registerWebModule(SomDoSistemaModule, 'SomDoSistemaModule');
