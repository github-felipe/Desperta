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
 * `Error` puro não distingue "sessão expirada" de "API fora do ar" nem de
 * "validação" — daí o app exibir a mensagem e seguir com sessão zumbi.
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

/**
 * Chamado quando uma requisição autenticada recebe 401. O App registra aqui o
 * logout automático — o token morreu num ponto só, sem cada tela tratar.
 */
let aoExpirarSessao: (() => void) | null = null;

export function registrarExpiraSessao(callback: (() => void) | null): void {
  aoExpirarSessao = callback;
}

/** Mensagem de configuração não é para o usuário final: o detalhe vai ao log. */
const ERRO_CONFIG = 'Falha interna do aplicativo. Reinstale ou fale com o suporte.';
const ERRO_TRANSPORTE = 'Não foi possível falar com o servidor. Verifique sua conexão.';
const ERRO_GENERICO = 'Não foi possível falar com o servidor. Tente de novo em instantes.';

// Função central de comunicação HTTP com a API Go.
export async function requisicao<T>(caminho: string, opcoes: Opcoes = {}): Promise<T> {
  if (!API_URL) {
    console.error('EXPO_PUBLIC_API_URL não definida: confira o arquivo mobile/.env');
    throw new ErroApi(ERRO_CONFIG, 0);
  }

  const cabecalhos: Record<string, string> = { 'Content-Type': 'application/json' };
  if (opcoes.token) {
    cabecalhos.Authorization = `Bearer ${opcoes.token}`;
  }

  let resposta: Response;
  try {
    resposta = await fetch(API_URL + caminho, {
      method: opcoes.metodo ?? 'GET',
      headers: cabecalhos,
      body: opcoes.corpo ? JSON.stringify(opcoes.corpo) : undefined,
      signal: opcoes.sinal,
    });
  } catch (e) {
    // Aborto proposital não é falha de rede: quem chamou precisa distinguir.
    if (ehAborto(e)) {
      throw e;
    }
    // Erro de transporte (sem rede, DNS, servidor fora do ar).
    throw new ErroApi(ERRO_TRANSPORTE, 0);
  }

  const dados = await resposta.json().catch(() => ({}) as Record<string, unknown>);

  if (resposta.status === 401 && opcoes.token) {
    aoExpirarSessao?.();
    throw new ErroApi('Sua sessão expirou. Entre de novo para continuar.', 401);
  }
  if (!resposta.ok) {
    const mensagem =
      typeof dados.error === 'string' && dados.error ? dados.error : ERRO_GENERICO;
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
