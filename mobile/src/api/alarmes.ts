import { ROTAS } from '../config';
import { requisicao } from '../servicos/http';
import { Alarme, DadosAlarme, Sessao } from '../tipos';

interface RespostaLista {
  data: Alarme[];
  meta: { total: number };
}

interface RespostaItem {
  data: Alarme;
  message?: string;
}

export async function listarAlarmes(sessao: Sessao, sinal?: AbortSignal): Promise<Alarme[]> {
  const resposta = await requisicao<RespostaLista>(ROTAS.alarmes, {
    token: sessao.token,
    sinal,
  });
  return resposta.data;
}

export async function buscarAlarme(sessao: Sessao, id: string): Promise<Alarme> {
  const resposta = await requisicao<RespostaItem>(`${ROTAS.alarmes}/${id}`, {
    token: sessao.token,
  });
  return resposta.data;
}

export async function criarAlarme(sessao: Sessao, dados: DadosAlarme): Promise<Alarme> {
  const resposta = await requisicao<RespostaItem>(ROTAS.alarmes, {
    metodo: 'POST',
    token: sessao.token,
    corpo: dados,
  });
  return resposta.data;
}

export async function editarAlarme(
  sessao: Sessao,
  id: string,
  dados: DadosAlarme,
): Promise<Alarme> {
  const resposta = await requisicao<RespostaItem>(`${ROTAS.alarmes}/${id}`, {
    metodo: 'PUT',
    token: sessao.token,
    corpo: dados,
  });
  return resposta.data;
}

export async function excluirAlarme(sessao: Sessao, id: string): Promise<void> {
  await requisicao(`${ROTAS.alarmes}/${id}`, {
    metodo: 'DELETE',
    token: sessao.token,
  });
}
