# Desperta mobile

App de despertador com desafios, em **Expo SDK 58 + React Native 0.88 +
TypeScript**. Esta pasta é só o app: a API vive em [`../backend`](../backend).

## Rodar

```bash
npm install
cp .env.example .env      # ajuste EXPO_PUBLIC_API_URL para o IP da máquina em celular físico
npx expo start -c
```

Com Expo Go no celular, `localhost` aponta para o próprio celular: use o IP da
máquina na mesma rede Wi-Fi (ex.: `http://192.168.0.15:8080`).

## Verificação

```bash
npx tsc --noEmit     # obrigatório antes de qualquer commit
npx expo-doctor      # se mexeu em dependências
```

Não há eslint configurado neste projeto. `npx expo lint` instala uma stack de
lint por fora — não use.

## Estrutura

```text
App.tsx       entrada: restaura sessão, escuta notificação, escolhe a tela
src/
  telas/        TelaLogin · TelaAlarmes · TelaDesafioAlarme
  componentes/  Botao · Campo · CabecalhoApp · FormularioAlarme · modais
  servicos/     http (API + 401 global) · jwt · armazenamento · agendaLocal · sons
  desafios/     catalogo.ts (metadados) · gerador.ts (questões)
  api/          auth.ts · alarmes.ts
  utils/        formatar.ts · numero.ts
  config.ts     API_URL + ROTAS
  tipos.ts      domínio        tema.ts  cores, tipografia, raio, espaço
```

A navegação é **manual** (estado no `App.tsx`), sem Expo Router. Telas novas
vão em `src/telas/` e são registradas no `App.tsx`.

## Testes

Ainda não há suíte automatizada no mobile. A verificação é `npx tsc --noEmit`
mais o fluxo manual descrito no [README raiz](../README.md#testes).

## Convenções

Veja [docs/desenvolvimento.md](docs/desenvolvimento.md): navegação manual,
alvo de toque 48, tokens do `tema.ts`, reflow de Dynamic Type acima de 1,3×,
nunca `allowFontScaling={false}`, e as armadilhas já pagas (teclado do Android
sem sinal, soneca com `alarmClock`, reagendamento sem `cancelAll` destrutivo).

> O [AGENTS.md](AGENTS.md) ainda é o template genérico do Expo (Expo Router,
> `src/app/`, `expo lint`) — nada disso existe aqui. `docs/desenvolvimento.md`
> descreve o projeto real.

## Licença

MIT do projeto: [../LICENSE](../LICENSE). O arquivo
[LICENSE-expo-template.md](LICENSE-expo-template.md) é a licença do template do
Expo, não deste app.
