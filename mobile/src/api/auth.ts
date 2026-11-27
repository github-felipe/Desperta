import { ROTAS } from '../config';
import { requisicao } from '../servicos/http';
import { Sessao, Usuario } from '../tipos';

export async function entrar(email: string, senha: string): Promise<Sessao> {
  return requisicao<Sessao>(ROTAS.login, {
    metodo: 'POST',
    corpo: { email, senha },
  });
}

export async function registrar(nome: string, email: string, senha: string): Promise<Sessao> {
  return requisicao<Sessao>(ROTAS.register, {
    metodo: 'POST',
    corpo: { nome, email, senha },
  });
}

export async function buscarPerfil(sessao: Sessao): Promise<Usuario> {
  return requisicao<Usuario>(ROTAS.me, {
    token: sessao.token,
  });
}
