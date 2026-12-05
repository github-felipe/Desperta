import { API_URL } from '../config';

type Metodo = 'GET' | 'POST' | 'PUT' | 'DELETE';

interface Opcoes {
  metodo?: Metodo;
  token?: string;
  corpo?: object;
}

/**
 * Chamado quando uma requisição autenticada recebe 401. O App registra aqui o
 * logout automático — antes o erro só era lançado e o usuário ficava travado
 * numa tela com lista em cache e uma mensagem pedindo para sair na mão.
 */
let aoExpirarSessao: (() => void) | null = null;

export function registrarExpiraSessao(callback: (() => void) | null): void {
  aoExpirarSessao = callback;
}

// Função central de comunicação HTTP com a API Go.
export async function requisicao<T>(caminho: string, opcoes: Opcoes = {}): Promise<T> {
  if (!API_URL) {
    // Mensagem de configuração não é para o usuário final: o app não foi
    // buildado corretamente. O detalhe técnico vai só para o log.
    console.error('EXPO_PUBLIC_API_URL não definida: confira o arquivo mobile/.env');
    throw new Error('Falha interna do aplicativo. Reinstale ou fale com o suporte.');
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
    });
  } catch {
    // Erro de transporte (sem rede, DNS, servidor fora do ar).
    throw new Error('Não foi possível falar com o servidor. Verifique sua conexão.');
  }

  const dados = await resposta.json().catch(() => ({}));

  if (resposta.status === 401 && opcoes.token) {
    aoExpirarSessao?.();
    throw new Error('Sua sessão expirou. Entre de novo para continuar.');
  }
  if (!resposta.ok) {
    throw new Error(
      dados.error ?? 'Não foi possível falar com o servidor. Tente de novo em instantes.',
    );
  }

  return dados as T;
}

export function mensagemDe(erro: unknown): string {
  return erro instanceof Error ? erro.message : 'Erro inesperado.';
}
