import { Alarme } from '../tipos';

/**
 * Mutação otimista de UMA linha da lista de alarmes.
 *
 * O bug que isto substitui: `setAlarmes(alarmes.map(...))` usa o fechamento do
 * render. Se duas mutações estiverem em voo (A ligou, B desligou) e a resposta
 * de A ainda não provocou re-render, o `map` de B parte de uma cópia que não tem
 * a mudança de A — e a escrita otimista de B **desfaz A**. O mesmo mecanismo,
 * no `catch`, revertia o alarme errado (a sonda D2 via `[true,true]` onde
 * esperava `[true,false]`).
 *
 * A regra aqui é cirúrgica: mexer só no `id` alvo, sobre a lista mais recente,
 * que o `setState` funcional entrega.
 */
export function comAtivo(lista: Alarme[], id: string, ativo: boolean): Alarme[] {
  return lista.map((a) => (a.id === id ? { ...a, ativo } : a));
}

/**
 * Rollback de uma mutação otimista que falhou.
 *
 * Duas disciplinas:
 * 1. só o item que falhou volta — nunca a lista inteira, que desfaria o
 *    trabalho de outra mutação já confirmada;
 * 2. só volta se ele **ainda estiver** no valor otimista. Se o usuário tocou de
 *    novo no mesmo switch depois da falha, o estado atual é intenção mais nova
 *    que o rollback e não deve ser sobrescrito.
 */
export function reverterAtivo(
  lista: Alarme[],
  id: string,
  otimista: boolean,
  anterior: boolean,
): Alarme[] {
  return lista.map((a) => {
    if (a.id !== id || a.ativo !== otimista) {
      return a;
    }
    return { ...a, ativo: anterior };
  });
}
