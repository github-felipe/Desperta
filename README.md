# Desperta

Aplicativo open-source de despertador com desafios modulares para acordar, construído com **React Native (Expo + TypeScript)** no front-end e **Golang** no back-end preparado para rodar localmente ou na **AWS (100% Always Free: Lambda + Function URL + DynamoDB)**.

## Arquitetura do Monorepo

```text
├── mobile/      # App React Native (Expo SDK 58 + TypeScript)
├── backend/     # API HTTP em Go (servidor local ou AWS Lambda ARM64)
├── curl/        # Payloads JSON e comandos curl para testar o CRUD pelo terminal
└── .gitignore   # Protege .env, tokens, samconfig.toml e dados locais
```

### Desafios disponíveis (extensível por categoria)
- **Matemática**
  - **Aritmética:** multiplicação, adição e subtração sem incógnitas (opção de incluir/excluir subtração).
  - **Equação de 1º grau:** isolamento de `x` (opção de permitir resultados negativos).
  - **Equação de 2º grau:** geradas a partir de raízes inteiras (opção entre pedir a maior raiz ou a soma das raízes).

Cada desafio adicionado ao despertador possui suas próprias configurações (quantidade, nível de dificuldade `facil | medio | dificil` e opções específicas).

---

## Como rodar localmente

### 1. Subir o Backend Go
```bash
cd backend
cp .env.example .env
# Edite backend/.env se quiser alterar a porta ou a JWT_SECRET local
go run ./cmd/api
```
A API sobe em `http://localhost:8080` gravando os dados localmente em `backend/data/desperta.json` (ignorado pelo Git).

### 2. Testar as rotas com `curl` (opcional)
Consulte [curl/README.md](curl/README.md) para testar `register`, `login`, `/v1/me` e todo o CRUD `/v1/alarmes` direto do terminal.

### 3. Rodar o App Mobile no Expo Go
```bash
cd mobile
cp .env.example .env
```
> **Importante:** no celular físico com Expo Go, `localhost` aponta para o próprio celular. Troque `EXPO_PUBLIC_API_URL` em `mobile/.env` pelo IP local da sua máquina na mesma rede Wi-Fi (ex.: `http://192.168.0.15:8080`).
>
> **Como descobrir o IP local da sua máquina:**
> - **Linux:** `hostname -I | awk '{print $1}'` *(ou `ip -4 addr show` e procure `inet 192.168.x.x` / `10.x.x.x` na interface Wi-Fi)*
> - **Windows (PowerShell / CMD):** `ipconfig` *(procure **Endereço IPv4** dentro do adaptador Wi-Fi)*
> - **macOS:** `ipconfig getifaddr en0` *(ou `en1` se o Wi-Fi estiver nessa interface)*

```bash
npx expo start -c
```

---

## Deploy na AWS (100% Always Free)

O template [backend/template.yaml](backend/template.yaml) provisiona exclusivamente recursos que permanecem gratuitos no plano **Always Free** da AWS (sem depender apenas do período inicial da conta).

### Pré-requisitos do deploy

Instale e configure **antes** de rodar os comandos abaixo — sem isso o `sam build`/`sam deploy` falha no meio:

1. **AWS CLI** autenticado: `aws --version`, e uma vez `aws configure` (Access Key, Secret, região `us-east-1`).
2. **AWS SAM CLI**: `sam --version`. Linux/macOS: `brew install aws-sam-cli` ou o instalador oficial. Windows: `winget install Amazon.SAM-CLI`.
3. **Docker** rodando (`docker info` responde sem erro) — o build do runtime `provided.al2023` acontece em container.
4. **Go 1.23+** (`go version`), usado pelo alvo de build do `Makefile`.

### Deploy

```bash
cd backend
sam validate --lint     # confere o template antes de gastar tempo de build
sam build
sam deploy --guided
```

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
