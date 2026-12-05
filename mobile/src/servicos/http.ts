import { API_URL } from '../config';

type Metodo = 'GET' | 'POST' | 'PUT' | 'DELETE';

interface Opcoes {
  metodo?: Metodo;
  token?: string;
  corpo?: object;
  /** Aborta a requisição (usado para descartar respostas obsoletas). */
  sinal?: AbortSignal;
}

/**
 * Erro de requisição com o status HTTP preservado.
 *
 * A versão anterior lançava `Error` puro, então quem chamava não conseguia
 * distinguir "sessão expirada" de "API fora do ar" nem de "validação" — daí o
 * app nunca deslogar num 401: só exibia a mensagem e seguia com sessão zumbi.
 */
export class ErroApi extends Error {
  readonly status: number;

  constructor(mensagem: string, status: number) {
    super(mensagem);
    this.name = 'ErroApi';
    this.status = status;
  }
}

/** `true` quando o erro significa que o token não vale mais. */
export function ehSessaoExpirada(erro: unknown): boolean {
  return erro instanceof ErroApi && erro.status === 401;
}

type OuvinteSessaoExpirada = () => void;
const ouvintesSessaoExpirada = new Set<OuvinteSessaoExpirada>();

/**
 * Assina o "token morreu" num ponto só. O `App` registra um handler que apaga a
 * sessão e volta ao login; qualquer chamada autenticada que receba 401 dispara
 * isso, sem cada tela precisar tratar.
 */
export function aoExpirarSessao(ouvinte: OuvinteSessaoExpirada): () => void {
  ouvintesSessaoExpirada.add(ouvinte);
  return () => ouvintesSessaoExpirada.delete(ouvinte);
}

function avisarSessaoExpirada(): void {
  for (const ouvinte of ouvintesSessaoExpirada) {
    try {
      ouvinte();
    } catch {
      // Um handler com defeito não pode derrubar a requisição original.
    }
  }
}

// Função central de comunicação HTTP com a API Go.
export async function requisicao<T>(caminho: string, opcoes: Opcoes = {}): Promise<T> {
  if (!API_URL) {
    throw new Error('EXPO_PUBLIC_API_URL não definida: confira o arquivo mobile/.env');
  }

  const cabecalhos: Record<string, string> = { 'Content-Type': 'application/json' };
  if (opcoes.token) {
    cabecalhos.Authorization = `Bearer ${opcoes.token}`;
  }

  const resposta = await fetch(API_URL + caminho, {
    method: opcoes.metodo ?? 'GET',
    headers: cabecalhos,
    body: opcoes.corpo ? JSON.stringify(opcoes.corpo) : undefined,
    signal: opcoes.sinal,
  });

  const dados = await resposta.json().catch(() => ({}) as Record<string, unknown>);

  if (resposta.status === 401 && opcoes.token) {
    avisarSessaoExpirada();
    throw new ErroApi('Sessão expirada. Entre novamente.', 401);
  }
  if (!resposta.ok) {
    const mensagem =
      typeof dados.error === 'string' && dados.error
        ? dados.error
        : `Erro ${resposta.status} ao chamar a API.`;
    throw new ErroApi(mensagem, resposta.status);
  }

  return dados as T;
}

export function mensagemDe(erro: unknown): string {
  return erro instanceof Error ? erro.message : 'Erro inesperado.';
}

/** `true` quando o erro foi um aborto proposital (troca de tela, nova requisição). */
export function ehAborto(erro: unknown): boolean {
  return erro instanceof Error && (erro.name === 'AbortError' || erro.message === 'Aborted');
}
