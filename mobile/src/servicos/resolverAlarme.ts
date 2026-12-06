import { buscarAlarme } from '../api/alarmes';
import { Alarme, Sessao } from '../tipos';
import { lerAlarmesLocais } from './alarmesLocal';
import { lerCacheAlarmes } from './armazenamento';

/**
 * De onde o alarme que está tocando pode ser lido, na ordem em que o toque na
 * notificação deve tentar. Exportado para o harness poder afirmar a **ordem**,
 * não só o resultado: a ordem é o que garante que o dado fresco do servidor
 * ganhe do retrato velho do cache.
 */
export type FonteDeAlarme = 'servidor' | 'cache' | 'locais';

export interface AlarmeResolvido {
  alarme: Alarme;
  fonte: FonteDeAlarme;
}

/**
 * Resolve o alarme de um toque em notificação.
 *
 * Vive aqui, e não dentro do `App`, porque o defeito do card F5 (o convidado
 * tocava e o app não abria a tela de desligar) era **invisível para a suíte**:
 * o handler morava no componente e nenhuma asserção chegava nele — 34 verdes
 * num app em que o despertador do convidado tocava sem tela.
 *
 * As três fontes, e por que cada uma existe:
 *
 * 1. **servidor** (`buscarAlarme`) — só com sessão. É o dado autoritativo: o
 *    alarme pode ter sido editado em outro aparelho e o id continua o mesmo.
 *    Best-effort: 401/offline caem para as fontes locais em vez de desistir.
 * 2. **cache** — o retrato da última sincronização. Cobre offline-com-conta e
 *    o instante pós-logout em que a adoção ainda não rodou (id do servidor).
 * 3. **locais** — a fonte do CONVIDADO (`desperta_alarmes_convidado`, id
 *    `local_…`). É a que faltava: a tela pula `salvarCacheAlarmes` quando não
 *    há sessão, então o alarme criado sem conta **nunca está no cache**.
 *
 * Devolve `null` quando nenhuma fonte conhece o id — o chamador decide (hoje:
 * não abre nada; abrir uma tela vazia seria pior).
 */
export async function resolverAlarmeParaToque(
  alarmeId: string,
  sessao: Sessao | null,
): Promise<AlarmeResolvido | null> {
  if (sessao) {
    try {
      const fresco = await buscarAlarme(sessao, alarmeId);
      if (fresco && !fresco.excluido) {
        return { alarme: fresco, fonte: 'servidor' };
      }
    } catch {
      // 401 / sem rede: as fontes locais decidem.
    }
  }

  const emCache = await lerCacheAlarmes();
  const doCache = emCache.find((a) => a.id === alarmeId);
  if (doCache) {
    return { alarme: doCache, fonte: 'cache' };
  }

  const locais = await lerAlarmesLocais();
  const local = locais.find((a) => a.id === alarmeId);
  if (local) {
    return { alarme: local, fonte: 'locais' };
  }

  return null;
}
