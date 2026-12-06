# Backend — Desperta API (Go)

API HTTP em Go que serve o app Desperta. Roda localmente como servidor HTTP comum
ou na AWS Lambda (`provided.al2023`, arm64) atrás de uma Function URL.

## Rodar localmente

```bash
cd backend
cp .env.example .env     # ajuste PORT/JWT_SECRET se quiser
go run ./cmd/api         # ou: make run
```

Sobe em `http://localhost:8080` gravando em `data/desperta.json` (ignorado pelo Git).
O `JWT_SECRET` do `.env.example` já tem os 32 caracteres mínimos; troque por um
valor aleatório antes de qualquer uso real.

O arquivo guarda os hashes bcrypt das senhas (permissão `0600`) — é ele que
mantém o login funcionando depois de reiniciar o processo. Versões anteriores
gravavam as contas **sem** `senha_hash`: essas contas continuam no arquivo,
ocupam o e-mail (o cadastro responde 409) e não autenticam mais — o hash se
perdeu, não há como recuperá-lo. O servidor avisa na subida quantas estão nessa
situação; a saída é apagar o `data/desperta.json` (perde também os alarmes, que
são só de desenvolvimento) ou remover essas entradas do JSON e cadastrar de novo.

## Testar

```bash
make test        # go test -v ./...
go build ./...   # compila tudo
```

A suíte cobre o fluxo CRUD completo, isolamento entre contas, rate limit de login
e regressões de contrato (limite de 30 sob concorrência, PUT parcial, `opcoes` de
desafio, corpo grande → 413, corpo com dois objetos JSON → 400). Um teste sobe o
router sobre um arquivo real e reabre o store duas vezes, para o login pós-restart
não regredir — com store só em memória o bug de persistência passava invisível.

Para testar a API de verdade pelo terminal, veja [`../curl/README.md`](../curl/README.md).

## Configuração (variáveis de ambiente)

| Variável | Default | Para que serve |
| :--- | :--- | :--- |
| `PORT` | `8080` | Porta do servidor local (ignorada na Lambda). |
| `JWT_SECRET` | — | Chave HMAC do JWT. Obrigatória; ≥ 32 caracteres na Lambda. |
| `JWT_TTL_HOURS` | `24` | Validade do token. |
| `STORAGE_DRIVER` | `file` | `file` (JSON local) ou `dynamodb`. |
| `LOCAL_DATA_FILE` | `data/desperta.json` | Arquivo do driver `file`. |
| `DYNAMODB_TABLE` | `desperta` | Tabela do driver `dynamodb`. |
| `CORS_ORIGIN` | `*` | Origem liberada no header CORS. |
| `APP_ENV` | `dev` | Ambiente. |

O `main` detecta a Lambda por `AWS_LAMBDA_FUNCTION_NAME` e, nesse caso, não lê `.env`.

## Estrutura

```text
backend/
├── cmd/api/main.go              # entrypoint: escolhe o driver e sobe HTTP ou Lambda
├── internal/
│   ├── auth/                    # bcrypt + emissão/validação de JWT
│   ├── config/                  # leitura de env e validação de configuração
│   ├── handler/                 # rotas HTTP, decodificação e mapeamento de erro
│   ├── middleware/              # CORS, limite de body, JWT e rate limit de login
│   ├── model/                   # tipos e validação de entrada
│   ├── repository/              # Store: implementações file e DynamoDB
│   └── server/                  # montagem do router
├── Makefile                     # run / test / build-lambda / build-DespertaApiFunction
└── template.yaml                # SAM: Lambda + Function URL + DynamoDB
```

## Contrato da API

Rotas públicas: `GET /health`, `POST /v1/auth/register`, `POST /v1/auth/login`.
Protegidas por `Authorization: Bearer <jwt>`: `GET /v1/me` e todo `/v1/alarmes`.

- **Erros** vêm sempre como `{"error": "mensagem"}`; o status é o contrato
  (400 validação, 401 credencial/token, 404 recurso de outra conta, 409 e-mail
  duplicado, 413 corpo grande, 429 rate limit, 503 falha de infraestrutura).
- **`PUT /v1/alarmes/{id}` faz merge:** campo omitido preserva o valor gravado.
  Enviar `null` explícito não é suportado — omita o campo para preservar.
- **`POST /v1/alarmes` é idempotente por conteúdo.** Se o usuário já tem um
  alarme **ativo** com a mesma assinatura de conteúdo, nada é gravado: a
  resposta é **200** com o registro que já existia, **mesmo `id`** da primeira
  chamada. Conteúdo novo responde **201**. Reenviar o mesmo alarme (retry de
  rede, relogin do modo convidado, duas abas) não duplica na conta.
  - A assinatura é o SHA-256 de: `horario`, `rotulo`, `dias_semana` (sem ordem),
    `desafios` (categoria, tipo, quantidade, dificuldade e `opcoes`, sem ordem e
    sem o `id` de cada desafio), `audio`, `audio_nome`, `soneca_minutos` e
    `limite_sonecas`. Ficam **fora**: `id`/`usuario_id`/`criado_em`/
    `atualizado_em` (do servidor) e `ativo`/`excluido` (estado, não identidade).
  - Consequência deliberada: **dois despertadores com o mesmo conteúdo são o
    mesmo alarme.** Se quiser dois às 06:00 iguais, diferencie o rótulo — dois
    idênticos seriam indistinguíveis na tela e o app já os deduplicava na
    leitura; a diferença é que agora o servidor também deduplica na escrita.
  - Apagar e recriar o mesmo conteúdo funciona (`201`, id novo). Duplicatas já
    gravadas antes desta regra **não são apagadas** — o próximo POST adota a
    identidade do mais antigo e devolve esse, sem criar uma terceira.
- **Limite de 30 alarmes por conta**, contando apenas os não excluídos. A
  checagem e a gravação acontecem na mesma operação do store, então criação
  concorrente não fura o limite. A conferência de conteúdo vem **antes** do
  limite: reenviar um alarme que a conta já tem não consome vaga nem responde
  "limite atingido".
- **Exclusão é lógica no armazenamento, mas invisível pela API:** `DELETE` marca
  `excluido=true` e devolve 200; depois disso, `GET`, `PUT` e `DELETE` do mesmo
  id respondem **404** — o mesmo que um id inexistente. Não há rota pública que
  devolva alarme excluído; auditoria de exclusão exigiria rota administrativa
  própria.

## Deploy (AWS SAM)

Pré-requisitos: SAM CLI, AWS CLI autenticado (`aws configure`) e Docker rodando
(o `sam build` usa container para o runtime `provided.al2023`).

```bash
cd backend
sam validate --lint
sam build
sam deploy --guided
```

O `BuildMethod: makefile` do `template.yaml` chama o alvo
`build-DespertaApiFunction` do `Makefile`, que compila
`GOOS=linux GOARCH=arm64` para `$ARTIFACTS_DIR/bootstrap`.

> **Não troque por `BuildMethod: go1.x`.** Aquele builder procura um binário
> `bootstrap` na raiz do `CodeUri`, e o entrypoint está em `./cmd/api` — o
> `sam build` falha com `stat .../backend/bootstrap: directory not found`.

Ao final, o SAM imprime `ApiUrl`; use em `mobile/.env` como `EXPO_PUBLIC_API_URL`.

## Limite de 30 alarmes no DynamoDB — backfill necessário

O limite é garantido por um contador atômico no item `USER#<id>` / `META`
(atributo `total_alarmes`), incrementado na mesma transação que grava o alarme e
**decrementado na mesma transação que exclui** — sempre em um `Update` próprio
apontando para `SK=META`, nunca no item `ALARM#<id>`.

> **Não anexe o decremento ao `Update` do alarme.** Um `SET total_alarmes = …`
> com a chave `SK=ALARM#<id>` grava no item errado: o `META` fica preso em 30
> para sempre (a conta para de criar) e cada alarme excluído ganha um
> `total_alarmes` espúrio. O `FileStore` não reproduz o defeito porque conta
> alarmes varrendo o mapa; só o driver `dynamodb` precisa deste teste —
> `internal/repository/dynamodb_integration_test.go`, que sobe contra DynamoDB
> Local via `DDB_ENDPOINT`.

O decremento usa `SET total_alarmes = if_not_exists(total_alarmes, :um) - :um`,
**sem** `ConditionExpression`. Em `TransactWriteItems` uma condição que falha
cancela a transação inteira: com `attribute_exists(total_alarmes)` uma conta
legada sem contador responderia `200` e o alarme **não** seria excluído. Com
`if_not_exists` a conta sem contador vai para 0 (segue permissiva, como abaixo) e
a exclusão sempre grava.

Contas criadas **antes** desse contador existir não têm o atributo, e a condição
`attribute_not_exists(total_alarmes) OR total_alarmes < :limite` as libera para
não bloqueá-las. Em um ambiente que já tinha dados, rode uma vez:

```bash
# por usuário: total_alarmes = número de alarmes não excluídos
aws dynamodb update-item \
  --table-name <stack>-dados \
  --key '{"PK":{"S":"USER#<id>"},"SK":{"S":"META"}}' \
  --update-expression 'SET total_alarmes = :n' \
  --expression-attribute-values '{":n":{"N":"<contagem>"}}'
```

Sem o backfill, essas contas continuam sujeitas ao overrun do limite — a
correção vale integralmente apenas para contas novas. O que **não** acontece mais
sem backfill é perder exclusão: o `DELETE` grava `excluido=true` em qualquer conta.

### Idempotência por conteúdo no DynamoDB — item `ALARM_IDEM#`

A mesma transação que grava o alarme também grava um item de identidade:

```
PK = USER#<id>
SK = ALARM_IDEM#<sha256 do conteúdo>
alarme_id  = <id do alarme que criou o item>
assinatura = <o hash, para inspeção>
criado_em  = <criado_em do alarme dono>
```

O `Put` desse item tem `attribute_not_exists(PK)`: se ele já existe, a transação
inteira é cancelada e o alarme apontado volta como `200`. É o que garante "só um
passa" entre requisições concorrentes — um GSI não serve porque não participa de
transação (duas requisições consultariam o índice antes de qualquer escrita e
ambas veriam "não existe").

O item **sobrevive ao `DELETE`** do alarme: apagar no `DELETE` deixaria uma janela
em que o alarme sumiu mas o item ainda existe, e um POST concorrente recriaria o
alarme apagado. Quem reencontra um item apontando para alarme excluído (ou cuja
assinatura não confere mais, por causa de um `PUT`) remove o item com condição no
`alarme_id` e repete a transação. `PUT` também move o item para a assinatura nova.

O prefixo `ALARM_IDEM#` não colide com `ALARM#`: a listagem filtra por
`begins_with(SK, "ALARM#")` e o `_` vem antes do `#`.

> **Não "limpe" itens `ALARM_IDEM#` em massa.** Um item órfão é inofensivo (o
> próximo POST o remove e recria), mas apagar todos também é: o pior caso é a
> conta voltar a aceitar um POST duplicado até a identidade ser reescrita. Não
> edite `alarme_id` à mão — a condição de remoção depende dele.

Itens de identidade **não existem** para alarmes gravados antes desta correção.
Para essas contas o servidor varre a lista de alarmes ativos (≤ 30, uma `Query`)
quando o item não existe e **adota** o mais antigo com a mesma assinatura em vez
de criar um irmão. Nada é apagado: duplicatas preexistentes ficam com o usuário;
o servidor só para de criar mais. O mesmo vale para o `FileStore`, que deriva a
identidade varrendo o mapa e portanto enxerga o legado sem tratamento especial.

## `opcoes` de desafio — política para alarmes legados

`opcoes` é um mapa fechado por tipo de desafio (`aritmetica` →
`incluir_subtracao: bool`; `equacao_1_grau` → `permitir_negativos: bool`;
`equacao_2_grau` → `objetivo: maior_raiz|soma_raizes`).

- **`POST /v1/alarmes` é estrito.** Chave desconhecida ou valor do tipo errado →
  `400`. Na criação o cliente está mandando um campo que o servidor não conhece;
  aceitar em silêncio esconderia o erro de integração.
- **`PUT /v1/alarmes/{id}` saneia chaves desconhecidas.** O app reenvia o alarme
  inteiro que copiou do servidor. Alarmes gravados pelo backend antigo carregam
  resíduo (`{"foo":123}`); recusar no `PUT` tornava a conta **somente-leitura**
  (switch, horário, rótulo: tudo `400`, culpando uma opção que o usuário nunca
  digitou). Na edição a chave desconhecida é **descartada**, a requisição
  responde `200` e o registro saneado é regravado. Valor do tipo errado em chave
  **conhecida** continua `400` nos dois verbos — isso é bug ativo do cliente, não
  resíduo de contrato.
