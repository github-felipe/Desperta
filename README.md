# Desperta

[![CI](https://github.com/github-felipe/Desperta/actions/workflows/ci.yml/badge.svg)](https://github.com/github-felipe/Desperta/actions/workflows/ci.yml)

Aplicativo open-source de despertador com desafios modulares para acordar, construído com **React Native (Expo + TypeScript)** no front-end e **Golang** no back-end, preparado para rodar localmente ou na **AWS (100% Always Free: Lambda + Function URL + DynamoDB)**.

## Sumário

- [Stack e versões](#stack-e-versões)
- [Arquitetura do monorepo](#arquitetura-do-monorepo)
- [Pré-requisitos](#pré-requisitos)
- [Como rodar localmente](#como-rodar-localmente)
- [Checks antes de abrir um PR](#checks-antes-de-abrir-um-pr)
- [Deploy na AWS (100% Always Free)](#deploy-na-aws-100-always-free)
- [Segurança para repositório open-source](#segurança-para-repositório-open-source)
- [Limitações conhecidas](#limitações-conhecidas)
- [Contribuindo](#contribuindo)
- [Licença](#licença)

## Stack e versões

| Camada | Tecnologia | Versão de referência |
| :--- | :--- | :--- |
| App mobile | React Native + Expo (TypeScript) | Expo SDK 58 (`expo ~58.1.0`), React Native 0.88, React 19 |
| API | Go (`net/http`, `ServeMux` com rotas por método) | Go 1.26 (`go.mod`) |
| Persistência local | Arquivo JSON (`STORAGE_DRIVER=file`) | padrão em desenvolvimento |
| Persistência AWS | DynamoDB (single-table, sem GSI) | `PROVISIONED` 5 RCU / 5 WCU |
| Infra AWS | AWS SAM (`backend/template.yaml`) | Lambda `provided.al2023` / `arm64` |
| Deploy | AWS SAM CLI | necessário apenas para `sam build` / `sam deploy` |

### Desafios disponíveis (extensível por categoria)

- **Matemática**
  - **Aritmética:** multiplicação, adição e subtração sem incógnitas (opção de incluir/excluir subtração).
  - **Equação de 1º grau:** isolamento de `x` (opção de permitir resultados negativos).
  - **Equação de 2º grau:** geradas a partir de raízes inteiras (opção entre pedir a maior raiz ou a soma das raízes).

Cada desafio adicionado ao despertador possui suas próprias configurações (quantidade, nível de dificuldade `facil | medio | dificil` e opções específicas).

---

## Arquitetura do monorepo

```text
├── mobile/            # App React Native (Expo SDK 58 + TypeScript)
│   ├── App.tsx        # Raiz do app: sessão, tema e navegação entre telas
│   ├── src/           # api/, componentes/, desafios/, servicos/, telas/, utils/, tema.ts, tipos.ts
│   ├── README.md      # Guia do app: rodar, estrutura, EXPO_PUBLIC_API_URL, verificação
│   ├── AGENTS.md      # Template genérico do Expo — NÃO descreve este app (ver nota)
│   ├── .env.example   # Variáveis públicas do Expo (copiar para .env)
│   └── LICENSE-expo-template.md  # Licença do template do Expo (não se aplica ao projeto)
├── backend/           # API HTTP em Go (servidor local ou AWS Lambda ARM64)
│   ├── cmd/api/       # entrypoint único (localhost e Lambda)
│   ├── internal/      # config, auth, handler, middleware, model, repository, server
│   ├── template.yaml  # AWS SAM (DynamoDB + Lambda + Function URL)
│   ├── Makefile       # run / test / build-lambda / clean
│   └── .env.example   # Variáveis do servidor (copiar para .env)
├── curl/              # Payloads JSON e roteiro de testes manuais da API
├── README.md          # Este arquivo
├── CONTRIBUTING.md    # Fluxo de contribuição e checks obrigatórios
├── LICENSE            # MIT — licença do projeto
└── .gitignore         # Protege .env, tokens, samconfig.toml e dados locais
```

Não existe `src/app/`: o app **não usa Expo Router**. A navegação é feita em
`App.tsx` por estado (`TelaLogin` → `TelaAlarmes` → `TelaDesafioAlarme`).

> **`mobile/AGENTS.md` não descreve este projeto.** É o template genérico do
> Expo e manda usar Expo Router com telas em `src/app/` e `npx expo lint` —
> nenhum dos dois existe aqui. Segui-lo cria estrutura inexistente. Enquanto
> não for substituído, **este README e [mobile/README.md](mobile/README.md) são
> a fonte**.

### Dentro de `mobile/src/`

```text
mobile/
├── App.tsx              # Sessão, tema e navegação manual entre telas
├── src/
│   ├── telas/           # TelaLogin, TelaAlarmes, TelaDesafioAlarme
│   ├── componentes/     # Botao, Campo, CabecalhoApp, FormularioAlarme e os modais
│   ├── servicos/
│   │   ├── http.ts          # cliente da API Go + sinal de sessão expirada
│   │   ├── agendaLocal.ts   # agendamento nativo dos alarmes e sonecas
│   │   ├── armazenamento.ts # sessão (SecureStore), cache e contador de sonecas
│   │   ├── jwt.ts           # leitura de claims e expiração do token
│   │   └── sons.ts          # catálogo de toques e resolução do áudio escolhido
│   ├── desafios/
│   │   ├── catalogo.ts  # metadados e configurações padrão de cada desafio
│   │   └── gerador.ts   # geração das questões de matemática
│   ├── api/             # chamadas tipadas por recurso (auth, alarmes)
│   ├── utils/           # formatação de dias, horário e próximo alarme
│   ├── config.ts        # API_URL e ROTAS (lê EXPO_PUBLIC_API_URL)
│   ├── tipos.ts         # contratos compartilhados com a API
│   └── tema.ts          # tokens de cor dos dois temas (claro e escuro)
├── scripts/             # verificação sem device (ver "Checks antes de abrir um PR")
└── app.json             # configuração Expo (plugins, permissões Android)
```

---

## Pré-requisitos

| Ferramenta | Versão | Necessário para |
| :--- | :--- | :--- |
| **Node.js** | `^22.13.0`, `^24.3.0`, `^26.0.0` ou `>=27` (exigência do Expo SDK 58) | app mobile |
| **npm** | 10+ (vem com o Node) | dependências do app |
| **Go** | 1.26+ | API local |
| **AWS SAM CLI** | versão com suporte a `provided.al2023` | **somente** deploy na AWS |
| **development build** do app | SDK 58 (`npx expo run:android` / `run:ios`) | rodar o app no aparelho — **Expo Go não serve** para testar o despertador |

Confira o que já está instalado:

```bash
node -v
go version
sam --version   # opcional, apenas para deploy
```

---

## Como rodar localmente

### 1. Subir o Backend Go

```bash
cd backend
cp .env.example .env
# Edite backend/.env se quiser alterar a porta, o JWT_SECRET local ou o arquivo de dados
go run ./cmd/api        # equivalente a: make run
```

A API sobe em `http://localhost:8080` e grava os dados localmente em
`backend/data/desperta.json` (ignorado pelo Git). O arquivo é criado no
primeiro registro — até lá o diretório `data/` pode não existir.

> `JWT_SECRET` é obrigatório: o servidor não sobe sem ele. Localmente qualquer
> valor não vazio serve; **na Lambda o mínimo é 32 caracteres** (o pacote
> `internal/config` valida e aborta o boot). Gere um valor forte com
> `openssl rand -hex 32`.

Verifique que subiu:

```bash
curl -s http://localhost:8080/health
# {"status":"ok","service":"desperta-api"}
```

### 2. Testar as rotas com `curl` (opcional)

Consulte [curl/README.md](curl/README.md) para testar `register`, `login`,
`/v1/me` e todo o CRUD `/v1/alarmes` direto do terminal, em Bash e em
PowerShell.

### 3. Rodar o App Mobile

O app é um despertador e **precisa de um development build**: em Expo Go o
alarme exato é impossível por construção (o processo é `host.exp.exponent`, cujo
manifesto não declara `SCHEDULE_EXACT_ALARM`; o trigger degrada para
`bestEffort` e atrasa minutos sob Doze). Guia completo em
[mobile/docs/dev-build.md](mobile/docs/dev-build.md).

```bash
cd mobile
cp .env.example .env
npm ci                              # instala exatamente o que está em package-lock.json
npx expo run:android --device       # gera android/, compila e instala (primeira vez)
npx expo start                      # depois: só JS/TS, sem recompilar
```

> **Importante:** em celular físico, `localhost` aponta para o próprio celular.
> Troque `EXPO_PUBLIC_API_URL` em `mobile/.env` pelo IP local da sua máquina na
> mesma rede Wi-Fi (ex.: `http://192.168.0.15:8080`). Em emulador Android, use
> `http://10.0.2.2:8080` (o emulador mapeia esse endereço para o `localhost` do
> host). No simulador iOS, `localhost` funciona.

**Como descobrir o IP local da sua máquina:**

- **Linux:** `hostname -I | awk '{print $1}'` *(ou `ip -4 addr show` e procure `inet 192.168.x.x` / `10.x.x.x` na interface Wi-Fi)*
- **Windows (PowerShell / CMD):** `ipconfig` *(procure **Endereço IPv4** dentro do adaptador Wi-Fi)*
- **macOS:** `ipconfig getifaddr en0` *(ou `en1` se o Wi-Fi estiver nessa interface)*

O app remove barras finais de `EXPO_PUBLIC_API_URL` automaticamente, então
tanto `http://host:8080` quanto `http://host:8080/` funcionam.

> **Expo Go × development build:** use Expo Go só para iterar UI. Notificações
> locais *aparecem* no Expo Go, mas a entrega **exata** de alarme no Android 12+
> exige a permissão no manifesto do processo — o que só um build nativo tem.
> Tudo que depende de configuração nativa (alarme exato, `eas build`/`eas update`)
> precisa de um *development build*: `npx expo run:android` /
> `npx expo run:ios`, ou `eas build --profile development`.

### 4. Abrir no navegador (opcional, experimental)

O script `npm run web` existe, mas **`react-dom` e `react-native-web` não estão
nas dependências**. Para usar a versão web:

```bash
cd mobile
npx expo install react-dom react-native-web
npm run web
```

Os trechos que tratam `Platform.OS === 'web'` existem apenas para facilitar
depuração (ex.: `localStorage` no lugar do SecureStore). O alvo do produto é
Android e iOS.

---

## Checks antes de abrir um PR

```bash
# Backend (roda no host, sem AWS, com store em memória)
cd backend
go vet ./...
go test ./...     # equivalente a: make test

# Mobile
cd mobile
npm run typecheck # = npx tsc --noEmit
npm run verificar # contraste + gerador de desafios + agenda/soneca + permissões
npx expo-doctor   # diagnostica dependências e configuração
```

`npm run verificar` é a suíte que substitui o teste em aparelho no que dá para
testar sem device: compila o TypeScript e roda contra o código real

O passo que prova os sons em `res/raw` roda `expo prebuild` — compilação nativa
de ≥1 GB de RSS, que derruba máquinas pequenas. Por isso a bateria é **dividida
em duas**: `npm run verificar` prova tudo que não materializa `android/`, e
`npm run verificar:prebuild` prova só esse passo.

```bash
npm run verificar            # seguro nesta máquina: nada de nativo
npm run verificar:prebuild   # num PC com memória: roda o prebuild de verdade
```

Sem a segunda, o passo aparece como `PULADO …` e entra numa contagem separada
das falhas; o rodapé diz `VERDE PARCIAL — 1 pulado(s), 0 falha(s)` em vez de
`TUDO VERDE`. Todo o resto da suíte roda igual.

O passo 4b é o **único** da suíte que materializa `android/` (num diretório
temporário, para conferir `res/raw`); nenhum outro compila nada nativo. É por
isso que `npm run verificar` é seguro em máquina pequena e o outro não.

- **Gerador de desafios:** 27 combinações × 60 mil questões, cada tipo
  reavaliado por um parser independente. Pega identidade sem solução, resposta
  que não satisfaz a equação impressa e questão impossível.
- **Agenda local e sonecas:** `expo-notifications` e `AsyncStorage` simulados,
  verificando que o limite de sonecas é respeitado, que a sincronização não
  apaga sonecas pendentes, que o teto de notificações do sistema é respeitado e
  que um alarme de ocorrência única é reagendado.
- **Contraste do tema:** 36 pares nos dois temas contra WCAG 1.4.3 e 1.4.11.
- **Permissões Android:** confere que `SCHEDULE_EXACT_ALARM` chega ao manifesto
  gerado (o config plugin do `expo-notifications` não a adiciona sozinho).

O app **não tem ESLint configurado** (não existe `eslint.config.js` nem script
`lint`). Para adoção, o caminho oficial do Expo é `npx expo lint`, que cria o
`eslint.config.js` estendendo `eslint-config-expo`.

Estado atual do `npx expo-doctor` (2 de 20 checks falhando, conhecidos):

| Check | Situação |
| :--- | :--- |
| Peer dependencies | faltam `expo-font` (requerido por `@expo/vector-icons`) e `expo-asset` (por `expo-audio`) |
| Versões do SDK | `expo` 58.1.0 vs `~58.1.1` esperado; `expo-notifications` 58.1.10 vs `~58.1.11` |

Para resolver: `npx expo install expo-font expo-asset` e
`npx expo install --fix`. Peer nativo ausente é o tipo de problema que passa no
`tsc` e quebra em *development build*, por isso vale fechar antes de publicar um
build.

---

## Deploy na AWS (100% Always Free)

O template [backend/template.yaml](backend/template.yaml) provisiona exclusivamente recursos que permanecem gratuitos no plano **Always Free** da AWS (sem depender apenas do período inicial da conta).

### Pré-requisitos do deploy

Instale e configure **antes** de rodar os comandos abaixo — sem isso o `sam build`/`sam deploy` falha no meio:

1. **AWS CLI** autenticado: `aws --version`, e uma vez `aws configure` (Access Key, Secret, região `us-east-1`).
2. **AWS SAM CLI**: `sam --version`. Linux/macOS: `brew install aws-sam-cli` ou o instalador oficial. Windows: `winget install Amazon.SAM-CLI`.
3. **Docker** rodando (`docker info` responde sem erro) — o build do runtime `provided.al2023` acontece em container.
4. **Go 1.26.8+** (`go version`; é o mínimo declarado em `backend/go.mod`), usado pelo alvo de build do `Makefile`.

### Deploy

```bash
cd backend
sam validate --lint     # confere o template antes de gastar tempo de build
sam build
sam deploy --guided
```

Durante o `--guided`, informe o `JwtSecret` com **32 caracteres ou mais**
(o parâmetro tem `NoEcho: true`, então ele não aparece em logs nem no
repositório). O `samconfig.toml` gerado é ignorado pelo Git.

O build é feito pelo `BuildMethod: makefile` do template, que chama o alvo `build-DespertaApiFunction` do [backend/Makefile](backend/Makefile) e compila `GOOS=linux GOARCH=arm64` para `bootstrap`.

Ao final do deploy, o SAM exibirá `ApiUrl`. Coloque essa URL em `mobile/.env` como `EXPO_PUBLIC_API_URL`.

Mais detalhes de configuração, contrato da API e deploy: [backend/README.md](backend/README.md).

### Por que cada recurso da AWS foi escolhido

- **AWS Lambda (`provided.al2023`, `arm64`, `128 MB`, `ReservedConcurrentExecutions: 5`):**
  - **Custo zero permanente:** oferece 1 milhão de requisições e 400.000 GB-segundos por mês no **Always Free** (não expira após 6/12 meses). Como um despertador tem tráfego esporádico (apenas ao cadastrar/editar/abrir o app), o *scale-to-zero* evita pagar por servidor ocioso 24h por dia.
  - **Performance em Go + `arm64`:** Go compila para um binário nativo (`bootstrap`) que roda direto no runtime `provided.al2023` sobre processadores Graviton (`arm64`), garantindo cold start mínimo e baixo consumo de memória (`128 MB`).
  - **Trava de segurança (`ReservedConcurrentExecutions: 5`):** impede que picos ou scripts maliciosos disparem dezenas de execuções paralelas e consumam a cota gratuita.

- **Lambda Function URL (`AuthType: NONE` + CORS):**
  - Entrega um endpoint **HTTPS público nativo sem custo adicional**, diferente do **Amazon API Gateway** (que possui limite gratuito apenas nos primeiros 12 meses) ou do **Application Load Balancer** (cobrado por hora).
  - `AuthType: NONE` delega a autorização para o middleware JWT (`Authorization: Bearer <token>`) dentro da própria API em Go, permitindo rotas públicas (`/health`, `/v1/auth/login`, `/v1/auth/register`) e rotas protegidas (`/v1/me`, `/v1/alarmes`) no mesmo endpoint.

- **Amazon DynamoDB (`PROVISIONED` fixo em `5 RCU / 5 WCU`, Single-Table Design):**
  - **Always Free permanente:** oferece **25 GB de armazenamento, 25 RCUs e 25 WCUs** todos os meses sem expirar (ao contrário do **Amazon RDS**, cuja gratuidade é temporária).
  - **Modo `PROVISIONED` sem Auto-Scaling:** configurado fixamente em `5 RCU / 5 WCU`. O modo `ON_DEMAND` cobra por requisição (não entra nessa franquia gratuita de RCUs/WCUs), e o Auto-Scaling poderia elevar a capacidade automaticamente gerando cobrança.
  - **Single-Table Design sem GSI:** usuários (`PK = USER#<id>`, `SK = PROFILE`), alarmes (`PK = USER#<id>`, `SK = ALARM#<id>`) e o índice transacional de e-mail único (`PK = EMAIL#<email>`, `SK = USER`) ficam na **mesma tabela**, evitando o custo e o consumo de RCUs/WCUs extras de um Índice Secundário Global (GSI).

- **AWS SAM (`backend/template.yaml`) + IAM (`DynamoDBCrudPolicy`):**
  - **Open-source safe:** toda a infraestrutura é parametrizada (sem AWS Account ID, ARNs pessoais ou buckets fixos no código), e o parâmetro `JwtSecret` usa `NoEcho: true` para não aparecer em logs ou no repositório.
  - **Menor privilégio:** a IAM Role criada automaticamente concede permissão apenas para operações CRUD na tabela específica desta stack (`!Ref DespertaTable`).

- **AWS Budgets (recomendado no painel):**
  - Gratuito para configurar alertas de custo; um alarme em **US$ 0,01** avisa imediatamente caso algum recurso fora do escopo seja criado manualmente.

### Recursos evitados de propósito

| Recurso evitado | Motivo |
| :--- | :--- |
| **EC2 / RDS** | Gratuidade limitada ao período/créditos iniciais da conta e exigem manutenção de SO/rede contínua. |
| **API Gateway** | Cota gratuita expira após 12 meses; a Lambda Function URL resolve HTTPS grátis de forma permanente. |
| **NAT Gateway / ALB / Elastic IP ocioso** | Geram cobrança fixa por hora mesmo sem tráfego algum. |
| **DynamoDB On-Demand / Auto-Scaling** | Cobra por requisição fora da franquia fixa de 25 RCU/WCU do Always Free. |

---

## Segurança para Repositório Open-Source

1. **Zero segredos versionados:** `.env`, `mobile/.env`, `backend/.env`, `curl/login.json`, `curl/register.json`, `backend/samconfig.toml` e `backend/data/` estão todos no `.gitignore`.
2. **Parâmetro seguro no deploy:** `JwtSecret` no `template.yaml` tem `NoEcho: true` e exige no mínimo 32 caracteres.
3. **Proteção contra abuso na sua conta AWS:**
   - `ReservedConcurrentExecutions: 5` na Lambda limita picos simultâneos;
   - O servidor Go restringe payloads a `16 KB`, limita a `30` alarmes por usuário e aplica rate-limit `429` após 5 tentativas erradas de login;
   - A IAM Role gerada dá acesso apenas à tabela específica da stack (`DynamoDBCrudPolicy`).
4. **Recomendado no painel da AWS e GitHub:**
   - Crie um alerta no **AWS Budgets** para **US$ 0,01**;
   - Ative **Secret Scanning / Push Protection** nas configurações de segurança do repositório no GitHub.

---

## Limitações conhecidas

Registradas para não prometer o que esta versão ainda não entrega. O
`npm run typecheck` passa em `strict`; tudo aqui foi verificado por execução
(`npm run verificar`), não por leitura de código.

**O que continua em aberto:**

- **Versão web não suportada:** ver [seção 4](#4-abrir-no-navegador-opcional-experimental).
- **O despertador exige build nativo — Expo Go não serve.** O
  `expo-notifications` consulta `canScheduleExactAlarms()`, que lê o manifesto
  do **processo**. No Expo Go o processo é `host.exp.exponent` e não declara
  `SCHEDULE_EXACT_ALARM`; o alarme é aceito e entregue em `bestEffort`
  (atraso de minutos sob Doze; em OEM agressivo pode não tocar até o
  desbloqueio). Isso não é configurável: **nenhum** ajuste no aparelho ou no
  `app.json` conserta o Expo Go. Teste de entrega exata exige
  `npx expo run:android` ou um APK/EAS build — guia em
  [mobile/docs/dev-build.md](mobile/docs/dev-build.md).
- **Alarme exato no Android: permissão declarada nas duas variantes.** O app
  declara `USE_EXACT_ALARM` (API 33+, concedida na instalação, não revogável —
  cobre Android 13+) **e** `SCHEDULE_EXACT_ALARM` (API 31+, concedida pelo
  usuário — cobre Android 12/12L, onde a primeira não existe). Só a segunda
  deixava toda instalação nova no Android 14+ negada por padrão; só a primeira
  deixaria 12/12L sem alarme exato. Em 12/12L o usuário ainda pode revogar em
  Ajustes → Apps → Alarmes e lembretes, e sem ela o sistema cai para
  `bestEffort`. `estadoAlarmeExato()`, em `servicos/agendaLocal.ts`, reporta o
  estado em tempo de execução e a tela mostra a faixa com o botão **Permitir**.
  As duas permissões chegam ao manifesto (verificado no introspect e no merge
  do Gradle).
- **Teto de notificações do sistema:** o iOS mantém no máximo 64 notificações
  locais pendentes e descarta o excedente em silêncio. O app se limita a 56
  triggers (reservando espaço para sonecas) e **avisa no console** quando corta.
  Com 30 alarmes de 7 dias ainda é preciso reduzir dias por alarme — o teto é do
  sistema operacional, não do app.
- **Sem teste em aparelho:** o áudio em modo silencioso/segundo plano, a
  notificação com o app morto, o Doze real e o `alarmClock` de ponta a ponta só
  se confirmam em device. A lógica de agendamento, o gerador de desafios e o
  estado das telas são cobertos por `npm run verificar`.

**Corrigido nesta versão** (cada item tem verificação executável em
`mobile/scripts/`, rodada por `npm run verificar`):

- **Equação de 1º grau "difícil" sem solução** — o sorteio de `a` começava em 2,
  e com `a = 2` o coeficiente da direita colapsava, gerando identidades como
  `2x − 7 = 2x − 7` (12,46% dos casos, medido em 200.000 gerações). O alarme
  ficava impossível de desligar. Agora `a >= 4` no nível difícil: 1,62 milhão de
  questões verificadas por parser independente, 0 identidades, 0 respostas
  inconsistentes.
- **Limite de sonecas não era aplicado** — o contador vivia só em `useState` e
  renascia cheio a cada remontagem da tela (sonecas infinitas). Agora é
  persistido por alarme e por ciclo em `AsyncStorage`, e zerado no disparo real.
- **Sincronização apagava sonecas pendentes** — `cancelAllScheduledNotificationsAsync()`
  foi substituído por cancelamento por id, com os ids de cada alarme guardados
  localmente.
- **Alarme de ocorrência única morria após tocar** — agora é reagendado por
  `reagendarAlarmeUnico()`, acionado pelo listener de notificação recebida.
- **Resposta negativa indigitável no Android** — `keyboardType="numeric"` não
  expõe a tecla de menos; o campo passou a usar o teclado `default` com filtro
  numérico na entrada.
- **Resposta antiga sobrescrevia a lista de alarmes** — `carregar()` agora tem
  guarda de sequência e `AbortController`.
- **Sessão expirada não deslogava** — um 401 em qualquer chamada autenticada
  agora derruba a sessão (`aoExpirarSessao` em `servicos/http.ts`).
- **"Próximo:" ignorava dias da semana** — o cabeçalho calcula o próximo
  instante real de disparo, não o menor HH:MM.
- **Contraste e alvos de toque** — tema com 36 pares verificados (WCAG 1.4.3 e
  1.4.11), alvos de 48×48, texto sobre o laranja em quase-preto, e nenhum
  `opacity` usado para indicar estado desabilitado. Ver `mobile/scripts/verifica-contraste.mjs`.

---

## Contribuindo

Leia [CONTRIBUTING.md](CONTRIBUTING.md) para o fluxo de branches, padrão de
commits, checks obrigatórios e como propor mudanças no contrato da API.

## Sobre este repositório

O **commit inicial** (`daaf3de`) é o app como ele existia antes deste trabalho.
**Do segundo commit em diante, o desenvolvimento foi feito como um estudo de
desenvolvimento com agentes Hermes.**

---

## Licença

Este projeto é distribuído sob a **licença MIT** — veja [LICENSE](LICENSE).

O arquivo `mobile/LICENSE-expo-template.md` é a licença do template do Expo
(© 650 Industries, Inc.) herdada na criação do app. Ele **não** se aplica ao
Desperta; foi mantido apenas para preservar o aviso de terceiros.
