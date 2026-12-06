# Desenvolvimento do mobile — convenções reais

> **Aviso:** `mobile/AGENTS.md` ainda é o template genérico do Expo e descreve
> um projeto que não é este (manda usar **Expo Router** com telas em
> `src/app/` e rodar `npx expo lint` — nenhum dos dois existe aqui). Enquanto
> ele não for substituído, **este documento é a fonte**. Seguir o AGENTS.md
> atual cria estrutura inexistente e quebra o app.

## O que é este app

App de despertador em **React Native 0.88 + Expo SDK 58 + TypeScript**, com
navegação **manual** e backend Go próprio. Estado local, notificações agendadas
localmente e um desafio que precisa ser resolvido para desligar o alarme.

## Expo muda a cada SDK — não confie no training data

Antes de escrever código que toque uma API do Expo, EAS ou React Native:

1. Leia a versão maior do pacote `expo` em `package.json` (hoje `~58.1.0`).
2. Busque a documentação **daquela** versão: `https://docs.expo.dev/versions/v58.0.0/`
3. Para o resto, `https://docs.expo.dev/llms.txt` — índice com correções de
   equívocos comuns de LLM. Siga os links; não responda de memória.
4. A tipagem instalada (`node_modules/expo-*/build/*.d.ts`) é o contrato
   definitivo: se a doc divergir dela, o `.d.ts` ganha. Exemplo real: o
   `TIME_INTERVAL` do `expo-notifications` **não** aceita `delivery`, enquanto
   `DATE` e `WEEKLY` aceitam.

## Comandos

Este projeto usa **npm** (`package-lock.json`; não há `bun.lock`). Use `npx`.

```bash
npx expo install <pacote>   # SEMPRE para adicionar dependência (resolve a versão do SDK)
npx expo start              # servidor de desenvolvimento
npx expo start -c           # idem, limpando o cache do Metro
npx tsc --noEmit            # typecheck — verificação obrigatória antes de commit
npx expo-doctor             # diagnostica dependências e config
npx expo install --fix      # corrige versões incompatíveis
```

**Lint não está configurado.** Não existe eslint nem `eslint-config-expo` no
`package.json`; `npx expo lint` tenta instalar a stack e altera o projeto. A
verificação automática hoje é só `npx tsc --noEmit`.

Typecheck não pega tudo: um `useTema();3` (statement morto) passou por `tsc` e
ficou no `App.tsx` até alguém ler o arquivo. Ao revisar, leia o diff.

## Navegação — manual, sem Expo Router

Não existe `expo-router`. Nada de `src/app/`, `_layout.tsx`, `Link` ou `router`.
A navegação é estado no `App.tsx`:

```text
App.tsx
├── verificando        → spinner
├── alarmeTocando      → TelaDesafioAlarme (key = id do alarme + modo teste/real)
├── !sessao            → TelaLogin
└── sessao             → TelaAlarmes (sheets por estado local)
```

Telas ficam em `src/telas/`. Para adicionar uma, crie o arquivo ali e registre a
condição no `App.tsx`. Sheets e diálogos são `<Modal>` do React Native dentro do
componente que os abre — não são rotas.

## Scripts do package.json

`start`, `android`, `ios`, `web` — todos são `expo start [...]`. Não há script
de teste nem de lint. `npx expo start --web` só funciona com
`react-native-web` + `react-dom` instalados (não estão, e adicionar altera o
app — decisão do mantenedor).

## Configuração e segredos

- A URL da API vem de `EXPO_PUBLIC_API_URL` (`src/config.ts`), copiada de
  `.env.example` para `.env`. Sem ela, toda requisição falha com mensagem de
  configuração (logada no console, não exibida ao usuário).
- Tudo que começa com `EXPO_PUBLIC_` **entra no bundle**: é público e
  extraível. Nunca ponha segredo ali.
- Celular físico: `localhost` é o próprio celular. Use o IP da máquina.

## Regras de código

- **Alvo de toque mínimo 48×48** (`ALVO` em `tema.ts`). `hitSlop` não substitui
  geometria quando o pai é menor que 48 — no RN o slop não ultrapassa o pai.
  Para manter um desenho pequeno, envolva-o num `Pressable` de 48.
- **Tokens, não literais:** cor do `useTema()`; fonte de `tipografia`; raio de
  `raio`; espaço de `espaco`. Não invente um 17º tamanho.
- **`minHeight`, nunca `height`** em container com texto (fonte do sistema pode
  estar a 200%).
- **Nunca `allowFontScaling={false}`.** Reflow (empilhar) acima de 1,3× via
  `FATOR_REFLOW`.
- **Contraste:** `borda` é divisória decorativa (1,2:1, intencional); limite de
  controle usa `bordaControle` (≥3:1). Cor de conteúdo: `texto` ou
  `textoSecundario`; `textoSuave` é alias depreciado.
- **Desabilitado troca cor, não opacidade** — opacidade derruba o contraste do
  rótulo junto com o fundo.
- **Estado derivado não se guarda em `state`**; reset por prop usa `key` no
  componente, não `useEffect` de reset.
- 401 em requisição autenticada derruba a sessão pelo callback global de
  `servicos/http.ts` (`registrarExpiraSessao`).
- Falha de rede não é "lista vazia": o estado de erro tem texto e ação própria.

## Builds nativos

`ios/` e `android/` não existem no repositório e são gerados (Continuous Native
Generation). Nunca crie ou edite esses diretórios à mão — configure em
`app.json` e config plugins. Módulo com código nativo novo exige development
build (`npx expo run:android` ou `eas build`), não roda no Expo Go.

## Armadilhas já pagas neste app

- Teclado `numeric` do Android **não tem tecla de sinal**: questão com resposta
  negativa usa teclado padrão + filtro em `utils/numero.ts` (e um botão ±).
- `TIME_INTERVAL` do expo-notifications não aceita `delivery: 'alarmClock'`; use
  gatilho `DATE` na soneca.
- Não faça `cancelAllScheduledNotificationsAsync()` antes de reagendar em lote:
  falha no meio deixa alarmes sem agenda e ninguém re-tenta.
- Equação de 1º grau "difícil" precisa de `a > d`; senão vira identidade
  (`2x − 7 = 2x − 7`) e qualquer resposta vale.
- O contador de sonecas vive no armazenamento (por alarme, por dia) — não no
  estado da tela, senão matar o app devolve sonecas infinitas.
