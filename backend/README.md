# Desperta Backend

API HTTP em Go (somente `net/http` da stdlib, sem framework) com autenticacao
JWT, armazenamento em arquivo JSON local ou DynamoDB (Single-Table), pronta para
rodar como servidor local ou como AWS Lambda (ARM64) atraves de Function URL.

Contrato atendido: [../curl/README.md](../curl/README.md). Visao geral do
projeto e deploy: [../README.md](../README.md).

## Requisitos

- Go 1.26+ (ver `go.mod`)
- `make` (opcional, os comandos sao triviais)
- AWS SAM CLI + AWS CLI + Docker e credenciais configuradas — **apenas** para
  deploy

## Comandos (Makefile)

| Alvo | O que faz |
| :--- | :--- |
| `make run` | sobe a API local (`go run ./cmd/api`), le `.env`, porta 8080, driver `file` |
| `make test` | `go test -v ./...` |
| `make test-race` | `go test -race ./...` — gate minimo para codigo concorrente (rate limiter, store) |
| `make build-lambda` | gera `bootstrap` (GOOS=linux GOARCH=arm64, CGO_ENABLED=0, tag `lambda.norpc`) — o mesmo binario que o `sam build` produz |
| `make build-DespertaApiFunction` | alvo exigido pelo `BuildMethod: makefile` do `template.yaml` quando o `sam build` chama o Makefile |
| `make clean` | remove `bootstrap` |

## Configuracao

Copie `.env.example` para `.env`. As 8 variaveis e onde cada uma vale:

| Variavel | Default | Onde vale |
| :--- | :--- | :--- |
| `APP_ENV` | `dev` | etiqueta de ambiente (local e Lambda) |
| `PORT` | `8080` | **somente local** (na Lambda quem escuta e o runtime) |
| `JWT_SECRET` | — (obrigatoria) | local e Lambda; **na Lambda exige >= 32 caracteres** |
| `JWT_TTL_HOURS` | `24` | local e Lambda |
| `STORAGE_DRIVER` | `file` | `file` ou `dynamodb` |
| `LOCAL_DATA_FILE` | `data/desperta.json` | somente driver `file` (diretorio `data/` nasce no primeiro cadastro) |
| `DYNAMODB_TABLE` | `desperta` | somente driver `dynamodb` (no deploy vem do template) |
| `CORS_ORIGIN` | `*` | local e Lambda |

Gerar uma chave real: `openssl rand -base64 32`.

## Rotas

Publicas:

- `GET /health`
- `POST /v1/auth/register`
- `POST /v1/auth/login`

Protegidas por `Authorization: Bearer <jwt>`:

- `GET /v1/me`
- `GET /v1/alarmes` · `POST /v1/alarmes`
- `GET /v1/alarmes/{id}` · `PUT /v1/alarmes/{id}` · `DELETE /v1/alarmes/{id}`

`PUT` e **substituicao integral** (nao merge): campo omitido volta ao default e
`desafios` ausente apaga os existentes.

## Dependencias (go.mod) e por que cada uma existe

- `aws-lambda-go` + `aws-lambda-go-api-proxy` — runtime Lambda + adaptador do
  `http.Handler` para eventos V2 da Function URL.
- `aws-sdk-go-v2` (+ `config`, `service/dynamodb`, `feature/dynamodb/attributevalue`)
  — persistencia DynamoDB.
- `golang-jwt/jwt/v5` — emissao/validacao do JWT (HS256).
- `golang.org/x/crypto` — bcrypt para hash de senha.
- `google/uuid` — IDs de usuario, alarme e desafio.

O module path e `github.com/seu-usuario/desperta/backend`: ao forkar/publishar,
renomeie e atualize os imports.

## Layout

```
cmd/api            main: carrega config, escolhe driver, sobe HTTP ou Lambda
internal/config    leitura de .env + validacao (JWT_SECRET >= 32 na Lambda)
internal/auth      JWT (HS256) e bcrypt
internal/middleware CORS, LimitBody (16 KB), Autenticar, LoginRateLimiter
internal/model     structs, normalizacao e validacao do dominio
internal/handler   handlers HTTP (auth, alarmes) + resposta/erro
internal/repository abstração Store + FileStore + DynamoDBStore
internal/server    montagem de rotas (ServeMux method+wildcard, Go 1.22+)
```

## Limite de 30 alarmes

O limite e por usuario e conta apenas alarmes **nao excluidos** (exclusao e
logica). A checagem e a escrita sao atomicas:

- `FileStore`: contagem e insercao sob o mesmo `Lock`.
- `DynamoDBStore`: `TransactWriteItems` com `Put` do alarme + `ADD total_alarmes`
  no item `USER#<id>` / `META`, condicionado a `total_alarmes < :limite`; a
  exclusao logica decrementa o mesmo contador (`if_not_exists(...) - 1`), entao
  excluir libera vaga — mesma semantica do `FileStore`.

**Backfill obrigatorio em tabelas que ja tem dados:** contas anteriores ao
contador nao tem o atributo `total_alarmes`, e a condicao `attribute_not_exists`
libera essas contas para nao bloquea-las. Rode uma vez por conta existente um
`UpdateItem` em `PK=USER#<id>`, `SK=META` com
`SET total_alarmes = :n`, onde `:n` e o numero de alarmes nao excluidos da
conta. Sem esse backfill, contas antigas continuam sujeitas ao overrun ate o
contador ser reconstruido (o `if_not_exists` da exclusao evita contador
negativo, mas nao reconstroi o valor real).

Se a politica mudar para "limite sobre o historico total" (incluindo
excluidos), e preciso mudar os dois drivers juntos: o `FileStore` teria que
contar todos os itens e a exclusao no DynamoDB deixaria de decrementar.

## Testar e deployar

- Testes automaticos: `make test` (ou `make test-race`).
- Testes manuais da API: [../curl/README.md](../curl/README.md).
- Deploy AWS: [../README.md](../README.md#deploy) —
  `cd backend && sam build && sam deploy --guided`. O `template.yaml` provisiona
  Lambda ARM64 128 MB, Function URL e DynamoDB 5/5 (dentro do Always Free).

O `template.yaml` usa `BuildMethod: makefile` e chama o alvo
`build-DespertaApiFunction`; o `BuildMethod: go1.x` anterior falhava no
`sam build` (builder procurava `bootstrap` na raiz do `CodeUri`).

## Comportamentos de contrato

- Limite de payload: 16 KB por requisicao. Corpo maior responde **413**; JSON
  malformado responde **400**.
- Login: 5 falhas em 15 minutos bloqueiam a chave IP+e-mail por 15 minutos, com
  **429** e `Retry-After` em segundos.
- E-mail duplicado no cadastro: **409**. E-mail so aceita ASCII (sem acentos).
- Exclusao de alarme e logica: o `GET` de detalhe continua devolvendo o registro
  com `excluido: true` para auditoria.
