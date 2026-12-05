# Desperta — app mobile

App React Native (Expo SDK 58 + TypeScript) do Desperta. O despertador só para
quando os desafios configurados forem resolvidos.

Para a visão do projeto inteiro (API em Go, deploy na AWS, licença), leia o
[README da raiz](../README.md). Este documento cobre só o app.

## Rodar

Pré-requisitos: **Node.js 22.13+** (ou 24.3+, 26+) e o **Expo Go** instalado no
celular, na mesma rede Wi-Fi da sua máquina.

```bash
cd mobile
cp .env.example .env
npm ci
npx expo start -c
```

`EXPO_PUBLIC_API_URL` no `.env` precisa apontar para a API Go:

| Onde você está rodando | Valor |
| :--- | :--- |
| Simulador iOS | `http://localhost:8080` |
| Emulador Android | `http://10.0.2.2:8080` |
| Celular físico (Expo Go) | `http://<IP-da-sua-máquina>:8080` |
| API na AWS | a `ApiUrl` devolvida pelo `sam deploy` |

Em celular físico, `localhost` é o próprio celular — é o erro nº 1 de quem está
começando. Descubra seu IP com `hostname -I` (Linux), `ipconfig` (Windows) ou
`ipconfig getifaddr en0` (macOS).

Tudo com prefixo `EXPO_PUBLIC_` entra no bundle do app e é legível no aparelho.
**Nunca coloque segredo nesse arquivo.**

## Estrutura

```text
App.tsx              # sessão, tema e navegação manual entre telas
src/
├── telas/           # TelaLogin, TelaAlarmes, TelaDesafioAlarme
├── componentes/     # Botao, Campo, CabecalhoApp, FormularioAlarme, modais
├── servicos/        # http, agendaLocal, armazenamento, jwt, sons
├── desafios/        # catalogo (configurações) e gerador (questões)
├── api/             # chamadas tipadas por recurso
├── utils/           # formatação de dias/horário e próximo alarme
├── config.ts        # API_URL e ROTAS
├── tipos.ts         # contratos compartilhados com a API
└── tema.ts          # tokens de cor dos temas claro e escuro
scripts/             # verificação sem device
app.json             # plugins do Expo e permissões Android
```

**Não existe `src/app/`.** O app não usa Expo Router: a navegação é estado em
`App.tsx`.

## Verificação

```bash
npm run typecheck   # tsc --noEmit, modo strict
npm run verificar   # gerador + agenda/sonecas + contraste + permissões Android
npx expo-doctor     # dependências e configuração do Expo
```

`npm run verificar` compila o TypeScript e exercita o código real com
`expo-notifications` e `AsyncStorage` simulados. Ele cobre o que dá para provar
sem aparelho: gerador de desafios sem questões impossíveis, limite de sonecas
persistido, soneca sobrevivendo à sincronização, teto de notificações do iOS,
alarme de ocorrência única sendo reagendado, contraste WCAG dos dois temas e a
permissão `SCHEDULE_EXACT_ALARM` no manifesto gerado.

O que **não** é coberto e exige device: áudio em modo silencioso/segundo plano,
notificação com o app morto, Doze real e `alarmClock` de ponta a ponta.

Não há ESLint configurado. Para adotar: `npx expo lint` em um PR separado.

## Convenções

- Toda cor vem de `useTema()` (`src/tema.ts`) — nunca hex literal numa tela.
  `borda` é divisória decorativa; `bordaControle` é limite de controle (≥3:1).
- Alvos de toque têm 48×48 na geometria: no React Native `hitSlop` não passa do
  View pai, então não dá para confiar nele para atingir o mínimo.
- Use `minHeight` (nunca `height` fixo) em tudo que contém texto, e nunca
  `allowFontScaling={false}`.
- Notificações são canceladas por id (`servicos/agendaLocal.ts` mantém o
  registro). Não reintroduza `cancelAllScheduledNotificationsAsync`: ele apaga
  sonecas pendentes.

Para convenções voltadas a agentes de IA, veja [AGENTS.md](AGENTS.md).
