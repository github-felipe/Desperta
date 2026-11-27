// Endereço base da API Go (local ou Lambda Function URL na AWS).
// Tudo que começa com EXPO_PUBLIC_ vai no pacote do app: nunca ponha segredos aqui.
export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? '').replace(/\/+$/, '');

export const ROTAS = {
  login: '/v1/auth/login',
  register: '/v1/auth/register',
  me: '/v1/me',
  alarmes: '/v1/alarmes',
};
