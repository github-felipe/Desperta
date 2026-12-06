/**
 * Contrato do módulo nativo `SomDoSistema` (Android + iOS).
 *
 * Os tipos moram separados do wrapper porque dois consumidores os usam: o
 * wrapper tipado (`src/servicos/despertadorNativo.ts`) e as sondas, que precisam
 * descrever o formato sem carregar o módulo nativo.
 */

/** Tipo de som do alarme, do ponto de vista de quem vai tocá-lo. */
export type TipoDeSom = 'sistema' | 'embutido' | 'arquivo';

export interface PedidoDeAlarmeNativo {
  alarmeId: string;
  /** `HH:MM`, hora de parede no fuso do aparelho. */
  horario: string;
  /** `dom`,`seg`,… — vazio = ocorrência única. */
  dias: string[];
  /** Id do canal que a notificação vai usar. */
  canalId: string;
  somTipo: TipoDeSom;
  /** Nome do arquivo (`bipe.wav`) ou URI (`content://…`); `null` para o sistema. */
  somValor?: string | null;
  titulo: string;
  corpo: string;
  /** Cria o canal antes de agendar (padrão `true`). */
  criarCanal?: boolean;
  nomeCanal?: string | null;
}

/** O que o iOS devolve em `pedirAutorizacaoDeAlarme`. */
export type EstadoAutorizacaoAlarme =
  | 'autorizado'
  | 'negado'
  | 'indefinido'
  | 'erro'
  | 'indisponivel';
