import AsyncStorage from '@react-native-async-storage/async-storage';
import { Alarme, DadosAlarme } from '../tipos';

/**
 * Alarmes do MODO CONVIDADO.
 *
 * Chave própria, separada do cache de leitura (`desperta_alarmes_cache`): no
 * convidado esta lista é a **fonte da verdade**, não um retrato do servidor.
 * Misturar as duas faria o app tratar os alarmes locais como "cópia velha" e
 * apagá-los na primeira falha de rede.
 *
 * O formato do registro é o mesmo `Alarme` da API, com campos que só existem
 * aqui (`id` local, `usuario_id` vazio, `excluido: false`) preenchidos pelo
 * repositório — assim a tela, o formulário e o agendador não precisam saber de
 * onde vem o dado.
 */
const CHAVE_ALARMES_LOCAIS = 'desperta_alarmes_convidado';

function agora(): string {
  return new Date().toISOString();
}

/** Id local estável o suficiente: sem servidor, o único requisito é não colidir. */
function novoId(): string {
  return `local_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export async function lerAlarmesLocais(): Promise<Alarme[]> {
  try {
    const bruto = await AsyncStorage.getItem(CHAVE_ALARMES_LOCAIS);
    if (!bruto) {
      return [];
    }
    const dados = JSON.parse(bruto) as unknown;
    if (!Array.isArray(dados)) {
      return [];
    }
    // Registro corrompido não pode derrubar a abertura do app: o que não tem
    // `id`/`horario` é descartado em vez de virar um alarme quebrado na lista.
    return dados.filter(
      (a): a is Alarme =>
        Boolean(a) &&
        typeof a === 'object' &&
        typeof (a as Alarme).id === 'string' &&
        typeof (a as Alarme).horario === 'string',
    );
  } catch {
    return [];
  }
}

export async function salvarAlarmesLocais(lista: Alarme[]): Promise<void> {
  await AsyncStorage.setItem(CHAVE_ALARMES_LOCAIS, JSON.stringify(lista));
}

export async function contarAlarmesLocais(): Promise<number> {
  return (await lerAlarmesLocais()).length;
}

export async function criarAlarmeLocal(dados: DadosAlarme): Promise<Alarme> {
  const lista = await lerAlarmesLocais();
  const carimbo = agora();
  const alarme: Alarme = {
    ...dados,
    id: novoId(),
    usuario_id: '',
    excluido: false,
    criado_em: carimbo,
    atualizado_em: carimbo,
  };
  await salvarAlarmesLocais([...lista, alarme]);
  return alarme;
}

export async function editarAlarmeLocal(id: string, dados: DadosAlarme): Promise<Alarme> {
  const lista = await lerAlarmesLocais();
  const atual = lista.find((a) => a.id === id);
  if (!atual) {
    // Mesma voz da API quando o alarme não existe: sem isso a tela mostraria
    // "erro inesperado" para um caso que tem nome.
    throw new Error('Despertador não encontrado.');
  }
  const atualizado: Alarme = { ...atual, ...dados, atualizado_em: agora() };
  await salvarAlarmesLocais(lista.map((a) => (a.id === id ? atualizado : a)));
  return atualizado;
}

export async function excluirAlarmeLocal(id: string): Promise<void> {
  const lista = await lerAlarmesLocais();
  await salvarAlarmesLocais(lista.filter((a) => a.id !== id));
}

/** Identidade "o usuário não distingue" — usada para não adotar duas vezes. */
function assinatura(alarme: Alarme): string {
  const desafios = alarme.desafios
    .map((d) => `${d.tipo}:${d.dificuldade}:${d.quantidade}`)
    .sort()
    .join(',');
  return [alarme.rotulo, alarme.horario, [...alarme.dias_semana].sort().join('|'), desafios].join('#');
}

/**
 * Torna alarmes da CONTA em alarmes do convidado.
 *
 * É o que impede o logout de esvaziar a tela: ao sair, os alarmes que vieram da
 * conta passam a ser do aparelho, com id local novo (o id do servidor não vale
 * mais para editar sem sessão) e sem `usuario_id`. Deduplica por assinatura, de
 * forma que sair e entrar repetidas vezes não multiplica a lista.
 *
 * **Carimba a origem** (`origem_conta: <userId>`). É o que permite ao relogin
 * distinguir "cópia do logout" de "alarme que o usuário criou sem conta": a
 * primeira já está na conta e não pode ser reenviada, a segunda é pendência de
 * verdade. Sem o carimbo o rótulo do sheet mentia em todo relogin e a conta
 * acumulava duplicata (o POST cria id novo).
 *
 * A adoção também é idempotente **por origem**, não só por conteúdo: se o
 * alarme já está no aparelho carimbado com a mesma conta, assinatura igual vira
 * 0 adotados mesmo que o usuário tenha mudado um campo na cópia local.
 *
 * Política de posse documentada no relatório: **o aparelho fica com uma cópia
 * utilizável** de tudo o que estava na tela; o servidor continua dono da versão
 * dele.
 */
export async function adotarComoLocais(
  alarmes: Alarme[],
  contaId?: string,
): Promise<number> {
  if (alarmes.length === 0) {
    return 0;
  }
  const atuais = await lerAlarmesLocais();
  // A dedupe por conteúdo continua valendo (dois alarmes iguais são
  // indistinguíveis na tela), mas alarme carimbado de OUTRA conta não bloqueia
  // a adoção: o usuário pode ter trocado de conta neste aparelho. Chamada sem
  // `contaId` (compatibilidade) deduplica contra tudo, como antes.
  const assinaturas = new Set(
    atuais
      .filter((a) => !contaId || !a.origem_conta || a.origem_conta === contaId)
      .map(assinatura),
  );
  const novos: Alarme[] = [];
  for (const alarme of alarmes) {
    const chave = assinatura(alarme);
    if (assinaturas.has(chave)) {
      continue;
    }
    assinaturas.add(chave);
    novos.push({
      ...alarme,
      id: novoId(),
      usuario_id: '',
      // O dono REAL do registro: o da conta de onde veio. `alarme.usuario_id`
      // serve de reserva para chamadas antigas (cache sem o campo).
      origem_conta: contaId || alarme.usuario_id || undefined,
      excluido: false,
    });
  }
  if (novos.length > 0) {
    await salvarAlarmesLocais([...atuais, ...novos]);
  }
  return novos.length;
}

/**
 * Alarmes locais que **de fato** faltam na conta `contaId`.
 *
 * Carimbado com a mesma conta = já está lá (a cópia do logout); nasceu no
 * aparelho (sem carimbo) = pendente. Carimbado de OUTRA conta também é
 * pendente: aquela conta não é mais a atual.
 */
export async function alarmesPendentesPara(contaId: string): Promise<Alarme[]> {
  const locais = await lerAlarmesLocais();
  return locais.filter((a) => !a.origem_conta || a.origem_conta !== contaId);
}

/** Quantos locais ainda precisam subir para `contaId`. `null` = convidado. */
export async function contarPendentesPara(contaId: string | null): Promise<number> {
  if (!contaId) {
    // Convidado: a conta de destino ainda é desconhecida. Só é pendência
    // **certa** o que nasceu no aparelho (sem carimbo); a cópia carimbada de
    // uma conta pode ir para a mesma conta (já está lá, não conta) ou para
    // outra. O rótulo do sheet é o que a spec exige honesto no relogin, e ali a
    // resposta certa é 0.
    const locais = await lerAlarmesLocais();
    return locais.filter((a) => !a.origem_conta).length;
  }
  return (await alarmesPendentesPara(contaId)).length;
}
