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
 * Política de posse documentada no relatório: **o aparelho fica com uma cópia
 * utilizável** de tudo o que estava na tela; o servidor continua dono da versão
 * dele. Se o usuário entrar de novo, o envio dos locais recria os que faltarem
 * e o dedupe por assinatura evita duplicata.
 */
export async function adotarComoLocais(alarmes: Alarme[]): Promise<number> {
  if (alarmes.length === 0) {
    return 0;
  }
  const atuais = await lerAlarmesLocais();
  const assinaturas = new Set(atuais.map(assinatura));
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
      excluido: false,
    });
  }
  if (novos.length > 0) {
    await salvarAlarmesLocais([...atuais, ...novos]);
  }
  return novos.length;
}
